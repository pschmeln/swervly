/**
 * Short original project examples for Action generation (Z5).
 * Two or three per skill family used in src/content/occupation-skills.ts.
 * These are shapes to learn from, not text to copy into a student's project.
 */

export type ProjectExample = {
  title: string;
  summary: string;
};

export const PROJECT_EXAMPLES: Readonly<Record<string, readonly ProjectExample[]>> = {
  "Reading, writing and math": [
    {
      title: "Method page",
      summary: "Turn a messy lab notebook into one page a classmate could follow without asking you.",
    },
    {
      title: "What the numbers say",
      summary: "Plot one week of measurements and write what they show and what they do not show.",
    },
  ],
  "Thinking and learning": [
    {
      title: "Three tries",
      summary: "Practice one method three times and note which part got easier and which did not.",
    },
    {
      title: "Teach-back card",
      summary: "Explain one class idea in six sentences a first-year student could use.",
    },
  ],
  "Working with people": [
    {
      title: "Three questions",
      summary: "Ask a working engineer three questions and write the useful part of each answer.",
    },
    {
      title: "Clear comments",
      summary: "Trade a draft with a classmate and comment only on what is hard to follow.",
    },
  ],
  "Problem solving": [
    {
      title: "Tight limit",
      summary: "Finish a small design under one tight limit, then write which limit hurt most.",
    },
    {
      title: "Two ways",
      summary: "Compare two ways to do a task and pick one with a reason a teammate can check.",
    },
    {
      title: "First break",
      summary: "Take a failed group build and name the first step where it went wrong.",
    },
  ],
  "Technical skills": [
    {
      title: "Odd readings",
      summary: "Log a simple sensor for a few days and flag the readings that do not fit the rest.",
    },
    {
      title: "File sorter",
      summary: "Write a small script that sorts a folder of lab files by date and type.",
    },
    {
      title: "Startup list",
      summary: "Make a startup checklist for a lab tool you already use, and test it once.",
    },
  ],
  "Systems thinking": [
    {
      title: "Flow sketch",
      summary: "Draw how material, energy, or information moves through a setup you know.",
    },
    {
      title: "One change",
      summary: "Change one input on a simple model and write what else has to move.",
    },
  ],
  "Managing resources": [
    {
      title: "Hour budget",
      summary: "Plan a two-week build on paper, then compare the plan with the hours you used.",
    },
    {
      title: "Cheaper list",
      summary: "Price one build from the campus shop and from a public catalog, then pick the cheaper set.",
    },
  ],
  Business: [
    {
      title: "One-page offer",
      summary: "Describe who a campus service helps, what it costs, and how you would know it worked.",
    },
    {
      title: "Five questions",
      summary: "Write five questions you would ask a campus group before building anything for them.",
    },
  ],
  Transportation: [
    {
      title: "Two routes",
      summary: "Time two ways across campus and write when each one is the better choice.",
    },
    {
      title: "Where it waits",
      summary: "Map how a package moves from a loading dock to a lab bench and where it sits.",
    },
  ],
  "Manufacturing and production": [
    {
      title: "Batch of ten",
      summary: "Make ten small copies of one part and record which step made them differ.",
    },
    {
      title: "Better order",
      summary: "Lay out a three-step build and time a second order that wastes less motion.",
    },
  ],
  "Engineering and technology": [
    {
      title: "One dimension",
      summary: "Build a simple mechanism from a reference, change one dimension, and measure the effect.",
    },
    {
      title: "Sketch to part",
      summary: "Make a part from your own dimensioned sketch and note where the sketch was unclear.",
    },
    {
      title: "Same slot",
      summary: "Measure five copies of a part and say whether they would fit the same slot.",
    },
  ],
  "Math and science": [
    {
      title: "Ten points",
      summary: "Collect ten measurements, fit a simple line, and mark the point that does not belong.",
    },
    {
      title: "Unit check",
      summary: "Take one formula from class and check every unit on a worked example.",
    },
  ],
  Health: [
    {
      title: "Where people wait",
      summary: "Sketch a check-in you have seen and mark where a person has to wait.",
    },
    {
      title: "Plain instruction",
      summary: "Rewrite one posted instruction so a new volunteer could follow it alone.",
    },
  ],
  "Education and training": [
    {
      title: "Five-minute lesson",
      summary: "Teach a classmate one lab skill and watch them do it without more help.",
    },
    {
      title: "Slightly harder",
      summary: "Write four practice problems that get a little harder, and try them on a friend.",
    },
  ],
  "Arts and humanities": [
    {
      title: "Object label",
      summary: "Write a short museum-style label for a tool or building on campus.",
    },
    {
      title: "Two accounts",
      summary: "Compare how two short sources describe the same event, and note one difference.",
    },
  ],
  "Law and public safety": [
    {
      title: "Rule walk",
      summary: "Read one campus lab rule and note where a real lab follows it and where it does not.",
    },
    {
      title: "Missed sign",
      summary: "List the warnings in one hallway and say which a new student would walk past.",
    },
  ],
  Communications: [
    {
      title: "One slide",
      summary: "Make one slide that tells a teammate what changed this week and what you need.",
    },
    {
      title: "Three sentences",
      summary: "Write a weekly update a busy teammate can read in under a minute.",
    },
  ],
};
