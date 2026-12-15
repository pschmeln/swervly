import {
  Column,
  getTableColumns,
  getTableName,
  is,
  Param,
  SQL,
  StringChunk,
  Table,
} from "drizzle-orm";

/**
 * In-memory Drizzle stand-in for the Action read tests. WHERE is applied, including
 * `and` and `inArray`, so a missing user filter returns another student's row.
 */

type MemoryRow = Record<string, unknown>;
type Scope = Record<string, MemoryRow>;

type Piece =
  | { kind: "op"; text: string }
  | { kind: "column"; value: Column }
  | { kind: "param"; value: unknown }
  | { kind: "sql"; value: SQL }
  | { kind: "list"; values: unknown[] };

type SelectState = {
  fields?: Record<string, unknown>;
  from: string;
  where?: SQL;
  order: SQL[];
  limit?: number;
};

const tables = new Map<string, MemoryRow[]>();
const queried: string[] = [];

function rows(name: string): MemoryRow[] {
  const found = tables.get(name);
  if (found) return found;
  const created: MemoryRow[] = [];
  tables.set(name, created);
  return created;
}

function executable<T>(run: () => T) {
  return {
    execute: run,
    then: (
      onfulfilled?: (value: T) => unknown,
      onrejected?: (reason: unknown) => unknown,
    ) => Promise.resolve().then(run).then(onfulfilled, onrejected),
  };
}

function pieces(expression: SQL): Piece[] {
  const out: Piece[] = [];
  const walk = (chunk: unknown) => {
    if (chunk == null) return;
    if (Array.isArray(chunk)) {
      if (chunk.every((item) => is(item, Param))) {
        out.push({ kind: "list", values: chunk.map((item: Param) => item.value) });
        return;
      }
      for (const item of chunk) walk(item);
      return;
    }
    if (is(chunk, SQL)) {
      out.push({ kind: "sql", value: chunk });
      return;
    }
    if (is(chunk, StringChunk)) {
      const text = chunk.value.join("").trim();
      if (text === "" || text === "(" || text === ")") return;
      out.push({ kind: "op", text });
      return;
    }
    if (is(chunk, Column)) {
      out.push({ kind: "column", value: chunk });
      return;
    }
    if (is(chunk, Param)) {
      out.push({ kind: "param", value: chunk.value });
      return;
    }
    const name = chunk instanceof Object ? chunk.constructor.name : typeof chunk;
    throw new Error(`Unsupported SQL chunk ${name}`);
  };
  for (const chunk of expression.queryChunks) walk(chunk);
  return out;
}

function fieldKey(column: Column): string {
  for (const [key, candidate] of Object.entries(getTableColumns(column.table))) {
    if (candidate === column) return key;
  }
  throw new Error(`Column ${column.name} is not on its table`);
}

function readColumn(column: Column, scope: Scope): unknown {
  const table = getTableName(column.table);
  const row = scope[table];
  if (!row) throw new Error(`No ${table} row in scope`);
  return row[fieldKey(column)];
}

function evalPieces(parts: Piece[], scope: Scope): boolean {
  if (parts.length === 1 && parts[0]?.kind === "sql") return evalSql(parts[0].value, scope);
  const bool = parts.find((part) => part.kind === "op" && (part.text === "and" || part.text === "or"));
  if (bool?.kind === "op") {
    const groups: Piece[][] = [[]];
    for (const part of parts) {
      if (part.kind === "op" && part.text === bool.text) groups.push([]);
      else groups[groups.length - 1]?.push(part);
    }
    const values = groups.map((group) => evalPieces(group, scope));
    return bool.text === "and" ? values.every(Boolean) : values.some(Boolean);
  }
  if (parts.some((part) => part.kind === "op" && part.text === "false")) return false;
  if (parts.some((part) => part.kind === "op" && part.text === "in")) {
    const column = parts.find((part) => part.kind === "column");
    const list = parts.find((part) => part.kind === "list");
    if (column?.kind !== "column" || list?.kind !== "list") throw new Error("Unsupported inArray predicate");
    const left = readColumn(column.value, scope);
    return list.values.some((value) => Object.is(value, left));
  }
  const equals = parts.find((part) => part.kind === "op" && part.text === "=");
  if (!equals) throw new Error(`Unsupported predicate: ${parts.map((part) => part.kind).join(",")}`);
  const columns = parts.filter((part) => part.kind === "column");
  const param = parts.find((part) => part.kind === "param");
  const leftColumn = columns[0];
  if (leftColumn?.kind !== "column") throw new Error("Comparison is missing a column");
  const left = readColumn(leftColumn.value, scope);
  const right = param?.kind === "param"
    ? param.value
    : columns[1]?.kind === "column"
      ? readColumn(columns[1].value, scope)
      : undefined;
  return Object.is(left, right);
}

function evalSql(expression: SQL, scope: Scope): boolean {
  return evalPieces(pieces(expression), scope);
}

function readOrder(expression: SQL): { table: string; key: string; direction: 1 | -1 } {
  const parts = pieces(expression);
  const nested = parts.length === 1 && parts[0]?.kind === "sql" ? pieces(parts[0].value) : parts;
  const column = nested.find((part) => part.kind === "column");
  if (column?.kind !== "column") throw new Error("orderBy is missing a column");
  return {
    table: getTableName(column.value.table),
    key: fieldKey(column.value),
    direction: nested.some((part) => part.kind === "op" && part.text === "desc") ? -1 : 1,
  };
}

function compare(left: unknown, right: unknown): number {
  if (left == null && right == null) return 0;
  if (left == null) return -1;
  if (right == null) return 1;
  if (left instanceof Date && right instanceof Date) return left.getTime() - right.getTime();
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "string" && typeof right === "string") {
    if (left === right) return 0;
    return left < right ? -1 : 1;
  }
  throw new Error("Unsupported orderBy value");
}

function project(fields: Record<string, unknown> | undefined, scope: Scope, from: string): MemoryRow {
  if (!fields) {
    const row = scope[from];
    if (!row) throw new Error(`Missing ${from} row`);
    return { ...row };
  }
  const projected: MemoryRow = {};
  for (const [key, value] of Object.entries(fields)) {
    if (is(value, Column)) projected[key] = readColumn(value, scope);
    else throw new Error(`Unsupported select field ${key}`);
  }
  return projected;
}

function runSelect(state: SelectState): MemoryRow[] {
  let scopes: Scope[] = rows(state.from).map((row) => ({ [state.from]: row }));
  if (state.where) scopes = scopes.filter((scope) => evalSql(state.where as SQL, scope));
  if (state.order.length > 0) {
    const orders = state.order.map(readOrder);
    scopes = [...scopes].sort((left, right) => {
      for (const order of orders) {
        const result = compare(left[order.table]?.[order.key], right[order.table]?.[order.key]) * order.direction;
        if (result !== 0) return result;
      }
      return 0;
    });
  }
  if (state.limit !== undefined) scopes = scopes.slice(0, state.limit);
  return scopes.map((scope) => project(state.fields, scope, state.from));
}

function select(fields?: Record<string, unknown>) {
  return {
    from(table: Table) {
      const state: SelectState = { fields, from: getTableName(table), order: [] };
      queried.push(state.from);
      const chain = {
        where(expression: SQL) {
          state.where = expression;
          return chain;
        },
        orderBy(...expressions: SQL[]) {
          state.order = expressions;
          return chain;
        },
        limit(count: number) {
          state.limit = count;
          return chain;
        },
        ...executable(() => runSelect(state)),
      };
      return chain;
    },
  };
}

export const db = { select };

export function resetReadMemory(): void {
  tables.clear();
  queried.length = 0;
}

export function seedReadMemory(table: string, next: readonly object[]): void {
  const target = rows(table);
  for (const row of next) target.push(structuredClone(row) as MemoryRow);
}

export function queriedTables(): string[] {
  return [...queried];
}
