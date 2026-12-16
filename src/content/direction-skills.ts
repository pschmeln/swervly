/**
 * Skills students rate on My plan, by direction (Atlas specialization). They replace the generic
 * O*NET skills ("Active Learning", "Mathematics") for setup and project generation.
 *
 * DRAFT for founder review (Claude, Dec 15, 2026). Names follow the co-op review skill lists
 * (src/content/skills.ts, src/content/major-skills.ts) where one fits. Each direction has 8 skills:
 * the work itself first, then the tools, then the people side.
 *
 *   importance   1-5: how central the skill is to an early-career job in this direction.
 *   targetLevel  1-5 on the setup scale (1 Never used it … 4 Can do it on my own, 5 Could teach it):
 *                where a strong co-op student should be. Gap = importance × max(0, target − rating).
 *
 * An occupation picked on Direction uses the specialization it is the primary occupation of
 * (else the first one that lists it): see directionSkillLinks in src/features/action/setup.ts.
 */

export type DirectionSkillFamily = "The work itself" | "Tools and methods" | "People and communication";

export type DirectionSkill = { name: string; family: DirectionSkillFamily; description: string };

export type DirectionSkillLink = { skillId: string; importance: number; targetLevel: number };

export const DIRECTION_SKILLS_STATUS = "draft: founder review pending (Dec 15, 2026)";

const W: DirectionSkillFamily = "The work itself";
const T: DirectionSkillFamily = "Tools and methods";
const P: DirectionSkillFamily = "People and communication";

const s = (name: string, family: DirectionSkillFamily, description: string): DirectionSkill => ({ name, family, description });

/** Every skill a direction can list. Ids are "sk:<slug>"; the slug never changes once students rate it. */
export const DIRECTION_SKILL_CATALOG: Readonly<Record<string, DirectionSkill>> = {
  // Electrical and computer engineering
  "sk:circuit-analysis": s("Circuit analysis", W, "Working out the voltages, currents and power in a circuit."),
  "sk:circuit-design": s("Circuit design", W, "Choosing parts and drawing schematics for a circuit that does a job."),
  "sk:pcb-design": s("PCB design", T, "Laying out printed circuit boards in a tool like KiCad or Altium."),
  "sk:soldering": s("Soldering and board assembly", T, "Building and reworking circuit boards by hand."),
  "sk:lab-instruments": s("Electronics lab instruments", T, "Measuring signals with a multimeter, oscilloscope and power supply."),
  "sk:circuit-simulation": s("Circuit simulation", T, "Checking a design in SPICE before you build it."),
  "sk:microcontrollers": s("Microcontroller programming", W, "Writing C or C++ that runs on a microcontroller like an Arduino or STM32."),
  "sk:digital-logic": s("Digital logic and FPGAs", W, "Designing logic circuits and describing hardware in Verilog or VHDL."),
  "sk:sensors-signals": s("Sensors and signals", W, "Reading sensors and cleaning up their signals."),
  "sk:power-electronics": s("Power electronics", W, "Designing converters, motor drives and power supplies."),
  "sk:embedded-debugging": s("Embedded debugging", T, "Finding firmware bugs with a debugger and a logic analyzer."),
  "sk:comm-protocols": s("Device communication protocols", W, "Connecting chips and devices over I2C, SPI, UART and CAN."),
  "sk:rtos": s("Real-time systems", W, "Writing firmware that meets timing deadlines, with or without an RTOS."),
  "sk:control-systems": s("Control systems", W, "Designing feedback loops that keep a system where you want it."),
  "sk:plc-programming": s("Controls and PLCs", T, "Programming PLCs and HMIs that run machines."),
  "sk:power-systems": s("Power systems", W, "Understanding generation, the grid and how power gets delivered."),

  // Mechanical, civil and process engineering
  "sk:cad-modeling": s("3D CAD modeling", T, "Modeling parts and assemblies in SolidWorks, Fusion or similar."),
  "sk:engineering-drawings": s("Engineering drawings and GD&T", T, "Making drawings with dimensions and tolerances others can build from."),
  "sk:mechanism-design": s("Mechanism design", W, "Designing linkages, gears and actuators that move the way you need."),
  "sk:strength-of-materials": s("Statics and strength of materials", W, "Working out loads and stresses and whether a part will hold."),
  "sk:fea": s("Finite element analysis (FEA)", T, "Predicting stress and deflection in a tool like ANSYS or Abaqus."),
  "sk:cfd": s("CFD simulation", T, "Simulating flow and heat transfer in a tool like Fluent or OpenFOAM."),
  "sk:fluids-thermo": s("Fluids and thermodynamics", W, "Working out flow, pressure, heat and energy in a system."),
  "sk:heat-transfer": s("Heat transfer", W, "Working out how heat moves by conduction, convection and radiation."),
  "sk:prototyping": s("Prototyping and fabrication", T, "Building test pieces with 3D printing, laser cutting and shop tools."),
  "sk:machining": s("Machining and shop work", T, "Making parts safely on a mill, lathe or CNC machine."),
  "sk:test-planning": s("Test planning", W, "Writing test plans that show whether a design meets its requirements."),
  "sk:data-acquisition": s("Data acquisition", T, "Collecting test data with sensors and tools like LabVIEW or a DAQ."),
  "sk:matlab": s("MATLAB and Simulink", T, "Analyzing data and building models in MATLAB or Simulink."),
  "sk:materials-selection": s("Materials selection", W, "Choosing a material for strength, weight, cost and environment."),
  "sk:materials-testing": s("Materials testing", T, "Testing hardness, tensile strength and microstructure in a lab."),
  "sk:materials-science": s("Materials science", W, "Understanding how structure and processing set a material's properties."),
  "sk:lean": s("Lean and process improvement", T, "Cutting waste from a process with tools like 5S and value stream maps."),
  "sk:spc": s("Statistical process control", T, "Using control charts and capability studies to keep a process in spec."),
  "sk:root-cause": s("Root cause analysis", T, "Finding why something failed with 5 Whys, fishbone diagrams and data."),
  "sk:quality-systems": s("Quality systems and standards", W, "Working within ISO 9001 and documenting inspections."),
  "sk:fmea": s("FMEA and risk analysis", T, "Listing how a design could fail and ranking what to fix first."),
  "sk:medical-regulations": s("Medical device regulations", W, "Working within FDA design controls and ISO 13485."),
  "sk:biomechanics": s("Biomechanics", W, "Understanding how muscles, bones and joints move and carry load."),
  "sk:robot-kinematics": s("Robot kinematics", W, "Working out how a robot arm or vehicle moves."),
  "sk:ros": s("ROS", T, "Building robot software with the Robot Operating System."),
  "sk:computer-vision": s("Computer vision", W, "Getting a computer to find and track things in camera images."),
  "sk:vehicle-systems": s("Vehicle systems", W, "Understanding powertrains, suspension, brakes and vehicle electronics."),
  "sk:aerodynamics": s("Aerodynamics", W, "Working out lift, drag and flow around a body."),
  "sk:composites": s("Composite structures", W, "Designing with carbon fiber and other layered materials."),
  "sk:structural-analysis": s("Structural analysis", W, "Working out the loads on beams, frames and buildings."),
  "sk:building-codes": s("Building codes and standards", W, "Designing to code requirements like ASCE 7 and the IBC."),
  "sk:civil-design-software": s("Civil design software", T, "Drafting in AutoCAD Civil 3D or Revit."),
  "sk:site-work": s("Site work and inspection", T, "Reading site plans, taking field measurements and inspecting work."),
  "sk:cost-estimating": s("Cost estimating", T, "Working out what a project will cost in labor and materials."),
  "sk:scheduling": s("Project scheduling", T, "Building schedules in a tool like Microsoft Project or Primavera."),
  "sk:construction-safety": s("Construction safety", W, "Running a safe site under OSHA rules."),
  "sk:construction-documents": s("Construction documents", W, "Reading drawings, specs, RFIs and change orders."),
  "sk:process-design": s("Process design", W, "Sizing and connecting the equipment in a chemical process."),
  "sk:mass-energy-balances": s("Mass and energy balances", W, "Tracking what goes in and comes out of a process."),
  "sk:process-safety": s("Process safety", W, "Spotting hazards in a plant with tools like HAZOP."),
  "sk:process-simulation": s("Process simulation", T, "Modeling a plant in Aspen or a similar simulator."),
  "sk:energy-analysis": s("Energy analysis", W, "Measuring where energy is used and finding ways to use less."),
  "sk:renewables": s("Renewable energy systems", W, "Sizing solar, wind and storage systems."),
  "sk:requirements": s("Requirements and systems engineering", T, "Writing requirements and tracing each one to a test."),

  // Research and science
  "sk:research-methods": s("Research methods", W, "Planning an experiment, controlling variables and keeping good records."),
  "sk:literature-review": s("Reading research papers", T, "Finding papers in your field and making sense of them."),
  "sk:scientific-writing": s("Scientific writing", P, "Writing up methods and results so others can check them."),
  "sk:lab-techniques": s("Lab techniques", T, "Running bench methods like pipetting, PCR and assays."),
  "sk:lab-safety": s("Lab safety", W, "Handling chemicals and samples safely."),
  "sk:analytical-instruments": s("Analytical instruments", T, "Running instruments like spectrometers and chromatographs."),
  "sk:field-sampling": s("Field sampling", T, "Collecting water, soil or air samples in the field."),
  "sk:gis": s("GIS mapping", T, "Making and analyzing maps in ArcGIS or QGIS."),
  "sk:environmental-regulations": s("Environmental regulations", W, "Working within EPA rules and permits."),
  "sk:field-mapping": s("Geologic field mapping", T, "Mapping rock units and structures in the field."),
  "sk:earth-materials": s("Earth materials", W, "Identifying rocks, minerals and soils and how they behave."),
  "sk:hydrology": s("Water and hydrology", W, "Understanding how water moves over and under the ground."),

  // Computing
  "sk:python": s("Python programming", T, "Writing Python to automate work and analyze data."),
  "sk:programming": s("Programming fundamentals", W, "Writing clear, working code in at least one language."),
  "sk:data-structures": s("Data structures and algorithms", W, "Choosing the right structures and algorithms for a problem."),
  "sk:git": s("Git and version control", T, "Tracking changes and working on a shared codebase."),
  "sk:web-frontend": s("Front-end web development", W, "Building web pages with HTML, CSS, JavaScript and a framework like React."),
  "sk:backend-apis": s("Back-end and APIs", W, "Building server code and APIs that store and serve data."),
  "sk:databases-sql": s("Databases and SQL", T, "Designing tables and writing SQL queries."),
  "sk:ui-ux": s("UI and UX design", W, "Designing screens people find easy to use."),
  "sk:test-automation": s("Automated testing", T, "Writing unit and integration tests that run on every change."),
  "sk:test-case-design": s("Test case design", W, "Writing test cases that find problems before users do."),
  "sk:bug-reporting": s("Bug reporting", P, "Writing bug reports a developer can reproduce and fix."),
  "sk:machine-learning": s("Machine learning", W, "Training and evaluating models that make predictions."),
  "sk:data-cleaning": s("Data cleaning", T, "Getting messy data into a shape you can analyze."),
  "sk:data-visualization": s("Data visualization", T, "Making charts and dashboards that explain data."),
  "sk:optimization": s("Optimization modeling", W, "Using linear programming and solvers to find the best plan."),
  "sk:simulation-modeling": s("Simulation modeling", T, "Modeling a system to test changes before making them."),
  "sk:networking": s("Computer networking", W, "Understanding how networks, IP addressing and protocols work."),
  "sk:linux": s("Linux and the command line", T, "Working in a Linux terminal and writing shell scripts."),
  "sk:security-fundamentals": s("Security fundamentals", W, "Understanding common attacks and how to defend against them."),
  "sk:threat-detection": s("Threat detection and response", W, "Watching logs and alerts to spot and handle attacks."),
  "sk:vulnerability-assessment": s("Vulnerability assessment", T, "Finding weaknesses in systems before attackers do."),
  "sk:requirements-gathering": s("Requirements gathering", P, "Finding out what users need and writing it down clearly."),
  "sk:process-mapping": s("Process mapping", T, "Drawing how work flows today and how it could work better."),
  "sk:excel": s("Spreadsheets and Excel", T, "Building spreadsheets with formulas, pivot tables and charts."),
  "sk:product-strategy": s("Product strategy", W, "Deciding which problems a product should solve, and in what order."),
  "sk:user-research": s("User research", P, "Interviewing and watching users to learn what they need."),
  "sk:roadmapping": s("Roadmaps and prioritization", T, "Ranking work by value and effort and planning releases."),
  "sk:product-analytics": s("Product analytics", T, "Measuring how people use a product and what changed."),

  // Business
  "sk:financial-statements": s("Reading financial statements", W, "Understanding income statements, balance sheets and cash flow."),
  "sk:financial-modeling": s("Financial modeling", T, "Building spreadsheet models of a company's future."),
  "sk:valuation": s("Valuation", W, "Working out what a company or investment is worth."),
  "sk:industry-research": s("Industry research", T, "Researching an industry, its companies and its trends."),
  "sk:risk-modeling": s("Risk modeling", W, "Measuring how much could be lost and how likely it is."),
  "sk:probability": s("Probability", W, "Reasoning about chance and expected outcomes."),
  "sk:accounting-principles": s("Accounting principles", W, "Recording transactions correctly under GAAP."),
  "sk:auditing": s("Auditing", W, "Checking records and controls for errors and gaps."),
  "sk:tax-basics": s("Tax basics", W, "Understanding how individual and business taxes work."),
  "sk:accounting-software": s("Accounting software", T, "Working in QuickBooks or an ERP like SAP."),
  "sk:problem-structuring": s("Structuring problems", W, "Breaking a messy question into parts you can answer."),
  "sk:slide-storytelling": s("Slides and storytelling", P, "Building slides that make a clear case."),
  "sk:client-communication": s("Working with clients", P, "Running meetings and keeping clients informed."),
  "sk:survey-design": s("Survey design", T, "Writing survey questions that get honest, usable answers."),
  "sk:research-interviews": s("Research interviews", P, "Interviewing people and taking useful notes."),
  "sk:market-sizing": s("Market sizing", W, "Estimating how many customers and how much money a market holds."),
  "sk:statistics": s("Statistics", W, "Using averages, spread and tests to decide what data really shows."),
  "sk:data-analysis": s("Data analysis", T, "Turning raw numbers into charts and conclusions."),
  "sk:stats-software": s("Statistics software", T, "Running analyses in R, SPSS, SAS or Stata."),

  // Healthcare
  "sk:patient-assessment": s("Patient assessment", W, "Taking vital signs and histories and noticing symptoms."),
  "sk:clinical-procedures": s("Clinical procedures", W, "Doing hands-on care tasks safely and by protocol."),
  "sk:medication-safety": s("Medication safety", W, "Giving and checking medications without errors."),
  "sk:anatomy-physiology": s("Anatomy and physiology", W, "Knowing how the body's systems work."),
  "sk:clinical-documentation": s("Clinical documentation", T, "Charting care accurately in an electronic health record."),
  "sk:patient-communication": s("Patient communication", P, "Explaining care in plain language and listening well."),
  "sk:infection-control": s("Infection control", T, "Preventing the spread of infection."),
  "sk:diagnostic-reasoning": s("Diagnostic reasoning", W, "Working from symptoms and tests to a likely cause."),
  "sk:pharmacology": s("Pharmacology", W, "Knowing how drugs work, their doses and their interactions."),
  "sk:prescription-processing": s("Prescription processing", T, "Checking and filling prescriptions accurately."),
  "sk:pharmacy-law": s("Pharmacy law", W, "Working within the laws on dispensing and controlled substances."),
  "sk:healthcare-operations": s("Healthcare operations", W, "Running schedules, staffing and budgets in a clinic or department."),
  "sk:health-informatics": s("Health information systems", T, "Working with EHRs, health data and privacy rules like HIPAA."),
  "sk:research-ethics": s("Research ethics and consent", W, "Protecting participants and following IRB and GCP rules."),
  "sk:study-coordination": s("Study coordination", T, "Recruiting participants and keeping a study on schedule."),
  "sk:exercise-prescription": s("Exercise prescription", W, "Planning exercise for a person's goals and limits."),
  "sk:rehab-techniques": s("Rehabilitation techniques", T, "Guiding patients through therapeutic exercise."),
  "sk:daily-living-assessment": s("Daily living assessment", W, "Assessing how well someone handles everyday tasks."),
  "sk:adaptive-equipment": s("Adaptive equipment", T, "Choosing tools and changes that make tasks easier."),
  "sk:nutrition-science": s("Nutrition science", W, "Knowing how food and nutrients affect health."),
  "sk:meal-planning": s("Meal planning", T, "Planning diets for health goals and conditions."),
  "sk:epi-methods": s("Epidemiology methods", W, "Measuring disease rates and choosing a study design."),
  "sk:health-education": s("Health education", P, "Teaching people how to stay healthy."),
  "sk:community-outreach": s("Community outreach", P, "Reaching community members and building their trust."),
  "sk:program-evaluation": s("Program planning and evaluation", T, "Planning a program and measuring whether it works."),

  // Education and people
  "sk:lesson-planning": s("Lesson planning", W, "Planning lessons with clear goals, activities and checks."),
  "sk:classroom-management": s("Classroom management", W, "Keeping a class focused, safe and on task."),
  "sk:assessment-design": s("Assessment design", T, "Writing quizzes and tasks that show what students learned."),
  "sk:differentiation": s("Differentiated instruction", T, "Adjusting teaching for students who learn differently."),
  "sk:subject-knowledge": s("Subject knowledge", W, "Knowing your subject well enough to explain it simply."),
  "sk:child-development": s("Child development", W, "Knowing how children grow and learn at each age."),
  "sk:play-based-learning": s("Play-based learning", T, "Planning play that builds early reading, math and social skills."),
  "sk:iep-support": s("IEPs and accommodations", T, "Writing and following individualized education programs."),
  "sk:behavior-support": s("Behavior support", W, "Planning positive responses to challenging behavior."),
  "sk:family-communication": s("Working with families", P, "Keeping parents and caregivers informed and involved."),
  "sk:advising-conversations": s("Advising conversations", P, "Helping someone weigh choices and set a plan."),
  "sk:career-resources": s("Career and academic resources", W, "Knowing majors, jobs and resources to point students to."),
  "sk:active-listening": s("Active listening", P, "Listening closely and reflecting back what you heard."),
  "sk:case-management": s("Case management", T, "Tracking a client's needs, services and progress."),
  "sk:crisis-response": s("Crisis response", W, "Staying calm and following protocol when someone is in crisis."),
  "sk:counseling-techniques": s("Counseling techniques", W, "Using methods like motivational interviewing and CBT skills."),
  "sk:psych-assessment": s("Psychological assessment", T, "Giving and scoring standardized tests."),
  "sk:case-notes": s("Confidential case notes", T, "Writing case notes that are accurate and kept private."),
  "sk:community-resources": s("Community resources", W, "Knowing the services in an area and connecting people to them."),
  "sk:recruiting": s("Recruiting and hiring", W, "Writing job posts and screening and interviewing candidates."),
  "sk:employment-law": s("Employment law basics", W, "Knowing the rules on hiring, pay and workplace rights."),
  "sk:hr-systems": s("HR systems", T, "Working in HR software and keeping employee records."),
  "sk:employee-relations": s("Employee relations", P, "Handling employee questions and conflicts fairly."),
  "sk:instructional-design": s("Instructional design", W, "Planning training with clear goals, using models like ADDIE."),
  "sk:elearning-tools": s("E-learning tools", T, "Building courses in tools like Articulate or a learning platform."),
  "sk:facilitation": s("Facilitation", P, "Running workshops and discussions that keep people engaged."),

  // Media, writing and design
  "sk:news-writing": s("News writing", W, "Writing accurate, tight stories on deadline."),
  "sk:source-interviewing": s("Interviewing sources", P, "Finding sources and asking questions that get real answers."),
  "sk:fact-checking": s("Fact-checking", T, "Checking every claim, name and number before it runs."),
  "sk:editing": s("Editing", W, "Tightening writing for clarity, accuracy and style."),
  "sk:style-guides": s("Style guides", T, "Following AP, Chicago or a house style consistently."),
  "sk:audience-writing": s("Writing for an audience", W, "Shaping a piece for who will read it and why."),
  "sk:content-strategy": s("Content strategy and SEO", T, "Planning content and helping people find it in search."),
  "sk:multimedia": s("Multimedia storytelling", T, "Telling stories with photo, audio and video."),
  "sk:technical-explaining": s("Explaining technical topics", W, "Turning complex technical material into clear steps."),
  "sk:documentation-tools": s("Documentation tools", T, "Writing docs in Markdown, a docs-as-code setup or MadCap Flare."),
  "sk:language-proficiency": s("Second-language proficiency", W, "Reading, writing and speaking a second language fluently."),
  "sk:terminology-research": s("Terminology research", T, "Finding the right term in specialized fields."),
  "sk:interpreting": s("Interpreting", W, "Carrying meaning between languages live."),
  "sk:cat-tools": s("Translation tools", T, "Working in CAT tools like Trados or memoQ."),
  "sk:cultural-context": s("Cultural context", P, "Adapting meaning and tone for another culture."),
  "sk:press-releases": s("Press releases", W, "Writing announcements that reporters will pick up."),
  "sk:media-relations": s("Media relations", P, "Building relationships with reporters and pitching stories."),
  "sk:crisis-communication": s("Crisis communication", W, "Responding quickly and honestly when something goes wrong."),
  "sk:social-media": s("Social media", T, "Planning and posting content and reading the results."),
  "sk:campaign-planning": s("Campaign planning", W, "Planning a campaign's goal, audience, message and channels."),
  "sk:marketing-analytics": s("Marketing analytics", T, "Measuring what a campaign did, with tools like Google Analytics."),
  "sk:brand-strategy": s("Brand strategy", W, "Deciding how a brand should look, sound and be known."),
  "sk:typography-layout": s("Typography and layout", W, "Arranging type and images so a page reads well."),
  "sk:design-software": s("Design software", T, "Working in Figma, Illustrator, Photoshop and InDesign."),
  "sk:visual-identity": s("Visual identity", W, "Designing logos, colors and type that work together."),
  "sk:portfolio": s("Building a portfolio", P, "Showing your best work and explaining your choices."),
  "sk:sketching": s("Sketching and ideation", T, "Sketching many ideas fast before choosing one."),
  "sk:design-presentation": s("Presenting design work", P, "Walking others through a design and taking feedback."),
  "sk:performance": s("Performance", W, "Performing music confidently for an audience."),
  "sk:music-theory": s("Music theory", W, "Understanding harmony, rhythm and form."),
  "sk:composition": s("Composition and arranging", W, "Writing and arranging music for voices or instruments."),
  "sk:rehearsal-leadership": s("Leading rehearsals", P, "Running rehearsals that get a group ready."),
  "sk:audio-recording": s("Audio recording and production", T, "Recording, editing and mixing in a DAW."),
  "sk:music-teaching": s("Teaching music", P, "Teaching lessons that build skill step by step."),

  // Government, law and society
  "sk:policy-research": s("Policy research", W, "Researching a problem and the options for solving it."),
  "sk:economic-analysis": s("Economic analysis", W, "Using economic data and reasoning to compare options."),
  "sk:policy-memos": s("Policy memos", P, "Writing short, clear recommendations for decision-makers."),
  "sk:qualitative-research": s("Qualitative research", W, "Running interviews, focus groups and fieldwork and finding themes."),
  "sk:archival-research": s("Archival research", W, "Finding and reading primary sources in archives."),
  "sk:collections-care": s("Collections care", T, "Handling, cataloging and preserving objects and records."),
  "sk:digital-collections": s("Digital collections", T, "Digitizing records and describing them with metadata."),
  "sk:public-programs": s("Exhibits and public programs", P, "Sharing history with the public through exhibits and talks."),
  "sk:legal-research": s("Legal research", T, "Finding cases, statutes and rules with tools like Westlaw."),
  "sk:legal-writing": s("Legal writing", W, "Writing memos and briefs that make a clear argument."),
  "sk:case-analysis": s("Case analysis", W, "Reading facts and law and spotting the issues."),
  "sk:evidence-handling": s("Evidence handling", T, "Collecting and documenting evidence so it holds up."),
  "sk:investigative-interviewing": s("Investigative interviewing", P, "Asking questions that get accurate accounts."),
  "sk:report-writing": s("Report writing", P, "Writing clear, factual reports."),
  "sk:forensic-analysis": s("Forensic analysis", W, "Analyzing physical or digital evidence in a lab."),
  "sk:justice-system": s("Justice system knowledge", W, "Knowing how courts, probation and corrections work."),
  "sk:risk-needs-assessment": s("Risk and needs assessment", T, "Assessing what support and supervision a person needs."),

  // Shared
  "sk:teamwork": s("Teamwork", P, "Working well with others toward a shared goal."),
  "sk:presenting": s("Presenting", P, "Explaining your work clearly to a group."),
  "sk:technical-writing": s("Technical writing", P, "Writing reports and documentation others can follow."),
  "sk:project-management": s("Project management", T, "Planning scope, schedule and budget and keeping work on track."),
  "sk:team-leadership": s("Leading a team", P, "Setting goals, dividing work and keeping a team moving."),
  "sk:budgeting": s("Budgeting", T, "Planning and tracking what a project spends."),
  "sk:professional-writing": s("Professional writing", P, "Writing emails and documents that are clear and correct."),
};

/** "slug:importance:target slug:importance:target …" → links. Keeps each direction on one line. */
function list(spec: string): readonly DirectionSkillLink[] {
  return spec
    .trim()
    .split(/\s+/)
    .map((item) => {
      const [slug, importance, target] = item.split(":");
      return { skillId: `sk:${slug}`, importance: Number(importance), targetLevel: Number(target) };
    });
}

/** Skills per Atlas specialization, most central first. */
export const DIRECTION_SKILLS: Readonly<Record<string, readonly DirectionSkillLink[]>> = {
  // Engineering: design
  "spec:robotics-mech-design": list("mechanism-design:5:4 cad-modeling:5:4 robot-kinematics:4:3 strength-of-materials:4:3 prototyping:4:4 microcontrollers:3:3 engineering-drawings:3:3 teamwork:3:4"),
  "spec:automotive-product-dev": list("vehicle-systems:5:3 cad-modeling:5:4 strength-of-materials:4:3 test-planning:4:3 engineering-drawings:4:3 fmea:3:3 data-analysis:3:3 teamwork:3:4"),
  "spec:medical-device-design": list("cad-modeling:5:4 medical-regulations:5:3 biomechanics:4:3 test-planning:4:3 fmea:4:3 prototyping:4:3 technical-writing:4:4 teamwork:3:4"),
  "spec:aerospace-structures": list("strength-of-materials:5:4 structural-analysis:5:3 fea:4:3 composites:4:3 cad-modeling:4:4 aerodynamics:3:3 technical-writing:3:3 teamwork:3:4"),
  "spec:civil-structures": list("structural-analysis:5:4 strength-of-materials:5:4 building-codes:4:3 civil-design-software:4:3 site-work:3:3 cost-estimating:3:3 technical-writing:3:3 teamwork:3:4"),
  "spec:manufacturing-process": list("lean:5:4 spc:4:3 root-cause:4:4 machining:4:3 cad-modeling:3:3 data-analysis:4:3 excel:4:4 teamwork:4:4"),
  "spec:industrial-automation": list("plc-programming:5:4 control-systems:5:3 sensors-signals:4:3 circuit-analysis:4:3 robot-kinematics:3:3 root-cause:3:3 python:3:3 teamwork:3:4"),
  "spec:quality-engineering": list("quality-systems:5:4 spc:5:3 root-cause:5:4 fmea:4:3 engineering-drawings:4:3 data-analysis:4:4 technical-writing:4:4 teamwork:3:4"),
  "spec:engineering-management": list("project-management:5:4 team-leadership:5:3 budgeting:4:3 scheduling:4:3 requirements:4:3 presenting:4:4 professional-writing:4:4 teamwork:4:4"),
  "spec:structural-simulation": list("fea:5:4 strength-of-materials:5:4 cad-modeling:4:4 matlab:3:3 python:3:3 test-planning:3:3 technical-writing:4:4 teamwork:3:4"),
  "spec:cfd-simulation": list("cfd:5:4 fluids-thermo:5:4 heat-transfer:4:3 cad-modeling:3:3 python:4:3 matlab:3:3 technical-writing:4:4 teamwork:3:4"),
  "spec:test-validation": list("test-planning:5:4 data-acquisition:5:3 lab-instruments:4:4 data-analysis:4:4 requirements:4:3 root-cause:3:3 technical-writing:4:4 teamwork:3:4"),
  "spec:thermal-management": list("heat-transfer:5:4 fluids-thermo:5:4 cfd:4:3 cad-modeling:3:3 data-acquisition:3:3 test-planning:3:3 technical-writing:3:3 teamwork:3:4"),
  "spec:energy-systems": list("fluids-thermo:5:4 energy-analysis:5:3 power-systems:4:3 renewables:4:3 power-electronics:3:3 data-analysis:4:3 technical-writing:3:3 presenting:3:4"),
  "spec:engineering-research": list("research-methods:5:4 literature-review:5:4 data-analysis:4:4 python:4:3 matlab:4:3 lab-instruments:3:3 scientific-writing:5:4 presenting:4:4"),
  "spec:materials": list("materials-science:5:4 materials-testing:5:4 materials-selection:4:3 lab-safety:4:4 data-analysis:4:3 research-methods:3:3 scientific-writing:3:3 teamwork:3:4"),
  "spec:circuit-hardware": list("circuit-analysis:5:4 circuit-design:5:4 pcb-design:4:3 lab-instruments:4:4 circuit-simulation:4:3 digital-logic:3:3 soldering:3:4 technical-writing:3:3"),
  "spec:embedded-systems": list("microcontrollers:5:4 comm-protocols:5:3 embedded-debugging:4:3 rtos:4:3 circuit-analysis:4:3 git:3:4 lab-instruments:3:3 technical-writing:3:3"),
  "spec:construction-management": list("construction-documents:5:4 scheduling:5:3 cost-estimating:5:3 construction-safety:5:4 site-work:4:3 project-management:4:3 client-communication:4:4 teamwork:4:4"),
  "spec:chemical-process": list("mass-energy-balances:5:4 process-design:5:3 process-safety:5:3 fluids-thermo:4:4 process-simulation:4:3 data-analysis:3:3 technical-writing:3:3 teamwork:3:4"),

  // Computing
  "spec:application-development": list("programming:5:4 web-frontend:4:3 backend-apis:4:3 databases-sql:4:3 git:4:4 data-structures:3:3 test-automation:3:3 teamwork:4:4"),
  "spec:robotics-software": list("programming:5:4 ros:5:3 robot-kinematics:4:3 computer-vision:4:3 control-systems:4:3 linux:4:4 git:3:4 teamwork:3:4"),
  "spec:software-testing": list("test-case-design:5:4 test-automation:5:3 programming:4:3 bug-reporting:4:4 git:3:4 databases-sql:3:3 requirements:3:3 teamwork:4:4"),
  "spec:data-science": list("python:5:4 statistics:5:4 machine-learning:4:3 data-cleaning:4:4 databases-sql:4:3 data-visualization:4:4 git:3:3 presenting:3:4"),
  "spec:operations-research": list("optimization:5:3 simulation-modeling:4:3 statistics:4:4 python:4:3 excel:4:4 probability:4:3 data-analysis:4:4 presenting:3:4"),
  "spec:cybersecurity": list("security-fundamentals:5:4 networking:5:4 linux:4:4 threat-detection:4:3 vulnerability-assessment:4:3 python:3:3 report-writing:3:4 teamwork:3:4"),
  "spec:systems-analysis": list("requirements-gathering:5:4 process-mapping:5:4 databases-sql:4:3 excel:4:4 project-management:3:3 networking:3:3 client-communication:4:4 professional-writing:3:4"),
  "spec:tech-product-management": list("product-strategy:5:3 user-research:5:3 roadmapping:4:3 product-analytics:4:3 requirements-gathering:4:4 ui-ux:3:3 presenting:4:4 teamwork:4:4"),

  // Business
  "spec:investment-analysis": list("financial-statements:5:4 valuation:5:3 financial-modeling:5:3 excel:5:4 industry-research:4:4 statistics:3:3 slide-storytelling:3:4 professional-writing:3:4"),
  "spec:risk-quant": list("probability:5:4 statistics:5:4 risk-modeling:5:3 python:4:3 financial-statements:3:3 excel:4:4 data-analysis:4:4 presenting:3:3"),
  "spec:accounting": list("accounting-principles:5:4 auditing:4:3 financial-statements:5:4 tax-basics:3:3 excel:5:4 accounting-software:4:3 professional-writing:3:4 client-communication:3:4"),
  "spec:consulting-strategy": list("problem-structuring:5:4 slide-storytelling:5:4 excel:5:4 industry-research:4:4 market-sizing:4:3 data-analysis:4:3 client-communication:4:4 teamwork:4:4"),
  "spec:market-research": list("survey-design:5:4 research-interviews:4:4 statistics:4:3 stats-software:3:3 market-sizing:4:3 data-visualization:4:3 excel:4:4 presenting:4:4"),

  // Healthcare
  "spec:clinical-nursing": list("patient-assessment:5:4 clinical-procedures:5:3 medication-safety:5:4 anatomy-physiology:4:4 clinical-documentation:4:4 infection-control:4:4 patient-communication:5:4 teamwork:4:4"),
  "spec:advanced-practice-nursing": list("diagnostic-reasoning:5:3 pharmacology:5:3 patient-assessment:5:4 anatomy-physiology:5:4 clinical-documentation:4:4 research-methods:3:3 patient-communication:5:4 teamwork:4:4"),
  "spec:health-services-management": list("healthcare-operations:5:3 health-informatics:4:3 budgeting:4:3 excel:4:4 data-analysis:4:3 project-management:4:3 team-leadership:3:3 professional-writing:4:4"),
  "spec:clinical-research": list("research-ethics:5:4 study-coordination:5:3 clinical-documentation:4:4 research-methods:4:3 data-analysis:3:3 excel:4:4 patient-communication:4:4 teamwork:3:4"),
  "spec:physician": list("anatomy-physiology:5:4 diagnostic-reasoning:5:3 patient-assessment:5:3 pharmacology:4:3 clinical-procedures:4:3 research-methods:3:3 patient-communication:5:4 teamwork:4:4"),
  "spec:physician-assistant": list("patient-assessment:5:4 diagnostic-reasoning:5:3 anatomy-physiology:5:4 pharmacology:4:3 clinical-procedures:4:3 clinical-documentation:4:4 patient-communication:5:4 teamwork:4:4"),
  "spec:pharmacy": list("pharmacology:5:4 medication-safety:5:4 prescription-processing:5:3 pharmacy-law:4:3 anatomy-physiology:3:3 clinical-documentation:3:3 patient-communication:5:4 teamwork:3:4"),
  "spec:physical-therapy": list("anatomy-physiology:5:4 biomechanics:5:3 rehab-techniques:5:3 exercise-prescription:4:3 patient-assessment:4:3 clinical-documentation:3:3 patient-communication:5:4 teamwork:3:4"),
  "spec:occupational-therapy": list("daily-living-assessment:5:3 adaptive-equipment:4:3 anatomy-physiology:4:4 rehab-techniques:4:3 patient-assessment:4:3 clinical-documentation:3:3 patient-communication:5:4 family-communication:3:4"),
  "spec:exercise-sport": list("exercise-prescription:5:4 anatomy-physiology:5:4 biomechanics:4:3 patient-assessment:4:3 nutrition-science:3:3 data-analysis:3:3 patient-communication:4:4 health-education:3:4"),
  "spec:nutrition": list("nutrition-science:5:4 meal-planning:5:4 anatomy-physiology:4:3 patient-assessment:3:3 clinical-documentation:3:3 research-methods:3:3 patient-communication:5:4 health-education:4:4"),
  "spec:epidemiology": list("epi-methods:5:3 statistics:5:4 stats-software:5:3 data-cleaning:4:3 research-methods:4:3 gis:3:3 scientific-writing:4:4 presenting:3:4"),
  "spec:community-health": list("health-education:5:4 community-outreach:5:4 program-evaluation:4:3 survey-design:3:3 data-analysis:3:3 community-resources:4:3 presenting:4:4 teamwork:4:4"),

  // Science
  "spec:lab-research": list("lab-techniques:5:4 lab-safety:5:4 research-methods:5:4 analytical-instruments:4:3 data-analysis:4:3 literature-review:4:3 scientific-writing:4:4 teamwork:3:4"),
  "spec:environmental-science": list("field-sampling:5:4 environmental-regulations:4:3 gis:4:3 lab-techniques:4:3 data-analysis:4:3 research-methods:3:3 report-writing:4:4 teamwork:3:4"),
  "spec:geoscience": list("earth-materials:5:4 field-mapping:5:3 gis:5:3 hydrology:4:3 data-analysis:4:3 python:3:3 report-writing:4:4 teamwork:3:4"),

  // Education and people
  "spec:secondary-teaching": list("subject-knowledge:5:4 lesson-planning:5:4 classroom-management:5:3 assessment-design:4:3 differentiation:4:3 family-communication:3:3 presenting:4:4 active-listening:3:4"),
  "spec:career-advising": list("advising-conversations:5:4 career-resources:5:4 active-listening:5:4 case-notes:3:3 facilitation:3:3 excel:3:3 presenting:3:4 professional-writing:4:4"),
  "spec:early-childhood": list("child-development:5:4 play-based-learning:5:4 classroom-management:5:3 lesson-planning:4:3 behavior-support:4:3 family-communication:5:4 active-listening:4:4 teamwork:3:4"),
  "spec:elementary-middle-teaching": list("lesson-planning:5:4 classroom-management:5:3 subject-knowledge:4:4 assessment-design:4:3 differentiation:4:3 child-development:4:3 family-communication:4:4 presenting:3:4"),
  "spec:special-education": list("iep-support:5:3 behavior-support:5:3 differentiation:5:4 child-development:4:3 lesson-planning:4:3 classroom-management:4:3 family-communication:5:4 teamwork:4:4"),
  "spec:hr": list("recruiting:5:4 employment-law:4:3 hr-systems:4:3 employee-relations:4:3 excel:4:4 data-analysis:3:3 professional-writing:4:4 presenting:3:4"),
  "spec:training-development": list("instructional-design:5:4 elearning-tools:4:3 facilitation:5:4 assessment-design:4:3 program-evaluation:3:3 technical-explaining:4:4 presenting:5:4 professional-writing:3:4"),
  "spec:social-work": list("case-management:5:4 community-resources:5:4 crisis-response:4:3 case-notes:4:4 counseling-techniques:3:3 active-listening:5:4 family-communication:4:4 teamwork:4:4"),
  "spec:counseling": list("counseling-techniques:5:3 active-listening:5:4 crisis-response:4:3 case-notes:4:4 case-management:4:3 community-resources:3:3 psych-assessment:3:3 teamwork:3:4"),
  "spec:psychology-practice": list("psych-assessment:5:3 counseling-techniques:5:3 research-methods:4:3 statistics:4:3 case-notes:4:4 research-ethics:4:3 active-listening:5:4 scientific-writing:3:3"),
  "spec:corrections-probation": list("justice-system:5:4 risk-needs-assessment:5:3 case-management:5:3 crisis-response:4:3 community-resources:4:3 report-writing:4:4 active-listening:4:4 teamwork:3:4"),

  // Media, writing and design
  "spec:technical-writing": list("technical-explaining:5:4 documentation-tools:5:3 editing:4:4 style-guides:4:3 research-interviews:3:3 ui-ux:3:3 technical-writing:5:4 teamwork:3:4"),
  "spec:product-design": list("sketching:5:4 cad-modeling:5:4 prototyping:4:3 user-research:4:3 materials-selection:3:3 design-software:4:3 design-presentation:4:4 teamwork:3:4"),
  "spec:journalism": list("news-writing:5:4 source-interviewing:5:4 fact-checking:5:4 editing:4:3 style-guides:4:4 multimedia:3:3 social-media:3:3 data-analysis:2:3"),
  "spec:writing-editing": list("editing:5:4 audience-writing:5:4 style-guides:5:4 fact-checking:4:3 content-strategy:3:3 research-interviews:3:3 professional-writing:4:4 teamwork:3:4"),
  "spec:translation": list("language-proficiency:5:4 terminology-research:5:3 cat-tools:4:3 interpreting:3:3 editing:4:4 style-guides:3:3 cultural-context:5:4 professional-writing:3:4"),
  "spec:public-relations": list("press-releases:5:4 media-relations:5:3 crisis-communication:4:3 social-media:4:4 campaign-planning:4:3 editing:3:4 presenting:3:4 teamwork:3:4"),
  "spec:marketing-management": list("campaign-planning:5:4 brand-strategy:4:3 marketing-analytics:5:3 social-media:4:4 market-sizing:3:3 excel:4:4 slide-storytelling:4:4 teamwork:4:4"),
  "spec:graphic-design": list("typography-layout:5:4 design-software:5:4 visual-identity:4:3 sketching:4:4 ui-ux:3:3 multimedia:3:3 portfolio:5:4 design-presentation:4:4"),
  "spec:music": list("performance:5:4 music-theory:5:4 composition:4:3 rehearsal-leadership:3:3 audio-recording:3:3 music-teaching:3:3 portfolio:3:3 teamwork:4:4"),

  // Government, law and society
  "spec:policy-analysis": list("policy-research:5:4 economic-analysis:4:3 statistics:4:3 data-analysis:4:3 gis:3:3 excel:4:4 policy-memos:5:4 presenting:3:4"),
  "spec:social-research": list("qualitative-research:5:3 survey-design:5:4 statistics:4:3 stats-software:4:3 research-ethics:4:3 literature-review:4:4 scientific-writing:4:4 research-interviews:4:4"),
  "spec:history-heritage": list("archival-research:5:4 collections-care:4:3 digital-collections:4:3 literature-review:4:4 public-programs:4:3 editing:3:3 professional-writing:4:4 presenting:3:4"),
  "spec:legal-practice": list("legal-research:5:4 legal-writing:5:4 case-analysis:5:3 editing:4:4 client-communication:4:3 research-interviews:3:3 presenting:4:4 professional-writing:4:4"),
  "spec:investigation-forensics": list("evidence-handling:5:4 forensic-analysis:5:3 investigative-interviewing:4:3 report-writing:5:4 justice-system:4:3 lab-safety:3:3 data-analysis:3:3 teamwork:3:4"),
};
