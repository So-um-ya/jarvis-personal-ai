import { WHEN_PARAMETER } from "./schedule-rules";

/**
 * Tools for the workflow assistant docked on the Workflows pages. Unlike the
 * assistant's other tools, these run in the browser and act on the page the
 * user is looking at (switch sections, open and fill a template, place and
 * edit nodes in the builder), so the user watches each change happen.
 * Shared by the server (to declare them on the voice session) and the client
 * (to run them).
 */

const STEP = { type: "integer", description: "Step number on the canvas, starting at 1." };

export const COPILOT_TOOLS = [
  {
    name: "ui_get_page",
    label: "Looking at the page",
    description:
      "What the user is looking at right now: the section (workflows, templates, builder or one workflow), plus its state (the builder's nodes and their problems, the open template and its inputs, or the workflow's steps). Call it before acting when you're not sure, and after changes to check them.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "ui_navigate",
    label: "Opening the page",
    description: "Go to a section of the Workflows area: the list of the user's workflows, the templates gallery, the drag-and-drop builder, or one workflow (with workflow_id).",
    parameters: {
      type: "object",
      properties: {
        section: { type: "string", enum: ["workflows", "templates", "builder", "workflow"] },
        workflow_id: { type: "string", description: "For section 'workflow'." },
      },
      required: ["section"],
      additionalProperties: false,
    },
  },
  {
    name: "template_open",
    label: "Opening the template",
    description:
      "Open a template on screen by name or description (e.g. 'linkedin news', 'the newsletter one'), optionally filling its inputs. The user sees the template's form. Then ask for any missing required inputs and call template_submit when they want it set up.",
    parameters: {
      type: "object",
      properties: {
        template: { type: "string", description: "Template id, name, or how the user described it." },
        inputs: { type: "object", description: "Input values by key (see ui_get_page), e.g. {\"topic\": \"fintech\"}.", additionalProperties: { type: "string" } },
      },
      required: ["template"],
      additionalProperties: false,
    },
  },
  {
    name: "template_set",
    label: "Filling in the template",
    description: "Fill in or change inputs of the template that's open on screen, and/or its approval mode.",
    parameters: {
      type: "object",
      properties: {
        inputs: { type: "object", additionalProperties: { type: "string" } },
        approvals: { type: "string", enum: ["ask_publish", "ask_each", "auto"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "template_submit",
    label: "Setting up the workflow",
    description: "Set up the open template as a workflow: a draft to review (run false), or start it now (run true, only if the user said to run it). Opens the new workflow.",
    parameters: { type: "object", properties: { run: { type: "boolean" } }, required: ["run"], additionalProperties: false },
  },
  {
    name: "template_to_builder",
    label: "Opening it in the builder",
    description: "Load the open template's steps into the drag-and-drop builder so they can be rearranged or extended.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_add_nodes",
    label: "Building the workflow",
    description:
      "Place a whole workflow on the builder canvas in one go (opens the builder if needed): every step, in order. Use this whenever the user describes more than one step. Give each node complete, specific instructions (no <placeholders>), so it's ready to run. node is an app ('gmail', 'linkedin', 'Instagram', 'Google Sheets'…), an agent ('research', 'image', 'copywriter', 'assistant') or 'schedule'.",
    parameters: {
      type: "object",
      properties: {
        nodes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              node: { type: "string" },
              action: { type: "string", description: "Which of its ready-made actions, e.g. 'publish a post', 'email it to me'." },
              title: { type: "string" },
              instructions: { type: "string" },
            },
            required: ["node", "title", "instructions"],
            additionalProperties: false,
          },
        },
        position: { type: "integer", description: "Insert starting at this step number. Omit to add at the end." },
      },
      required: ["nodes"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_add_node",
    label: "Adding a node",
    description:
      "Add a node to the builder canvas (opens the builder if needed). node is an app (e.g. 'gmail', 'linkedin', 'Google Sheets') or an agent ('research', 'image', 'copywriter', 'assistant') or 'schedule'. action picks one of its ready-made actions (e.g. 'email it to me', 'publish a post', 'write an email'); or give instructions to write the step yourself. Replace any <placeholder> in the result with real details via builder_update_node.",
    parameters: {
      type: "object",
      properties: {
        node: { type: "string" },
        action: { type: "string", description: "Which of the node's actions, in the user's words." },
        title: { type: "string" },
        instructions: { type: "string", description: "Full, specific instructions for the agent." },
        position: { type: "integer", description: "Insert as this step number (1 = first). Omit to add at the end." },
      },
      required: ["node"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_update_node",
    label: "Editing the node",
    description: "Change a builder node: title, instructions, agent, its action, or a schedule (run_at as local date-time 'YYYY-MM-DDTHH:mm'; schedule false removes it).",
    parameters: {
      type: "object",
      properties: {
        step_number: STEP,
        title: { type: "string" },
        instructions: { type: "string" },
        agent: { type: "string", enum: ["research", "image", "copywriter", "assistant", "publisher"] },
        action: { type: "string", description: "Switch to another of the node's ready-made actions." },
        run_at: { type: "string" },
        schedule: { type: "boolean" },
      },
      required: ["step_number"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_remove_node",
    label: "Removing the node",
    description: "Remove a node from the builder canvas.",
    parameters: { type: "object", properties: { step_number: STEP }, required: ["step_number"], additionalProperties: false },
  },
  {
    name: "builder_move_node",
    label: "Moving the node",
    description: "Move a builder node to another position.",
    parameters: {
      type: "object",
      properties: { step_number: STEP, to_position: { type: "integer", description: "The step number it should become." } },
      required: ["step_number", "to_position"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_select_node",
    label: "Showing the node",
    description: "Select a builder node so its settings show on screen.",
    parameters: { type: "object", properties: { step_number: STEP }, required: ["step_number"], additionalProperties: false },
  },
  {
    name: "builder_set_workflow",
    label: "Updating the workflow",
    description: "Set the builder workflow's name and/or approval mode (ask_publish: ask before anything is posted or sent; ask_each: approve every step; auto: no approvals).",
    parameters: {
      type: "object",
      properties: { name: { type: "string" }, approvals: { type: "string", enum: ["ask_publish", "ask_each", "auto"] } },
      additionalProperties: false,
    },
  },
  {
    name: "builder_clear",
    label: "Clearing the canvas",
    description: "Remove every node from the builder, only when the user asks to start over.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_create",
    label: "Creating the workflow",
    description:
      "Create the workflow from the builder canvas, only when the user says so. run false makes a draft to review; run true starts it now (only if they said run/start). Fails with the problems to fix if a node isn't ready.",
    parameters: { type: "object", properties: { run: { type: "boolean" } }, required: ["run"], additionalProperties: false },
  },
  {
    name: "builder_schedule",
    label: "Scheduling the workflow",
    description:
      "Schedule the workflow on the builder canvas to run once or on repeat ('post this every morning at 9', 'every Monday'). Uses the canvas as it is (fix any problems first). approvals: ask_publish (default: each run waits for the user's yes before posting or sending) or auto (runs unattended, only if the user wants that).",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        when: WHEN_PARAMETER,
        approvals: { type: "string", enum: ["ask_publish", "ask_each", "auto"] },
      },
      required: ["when"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_save_template",
    label: "Saving the template",
    description: "Save the builder canvas as one of the user's templates.",
    parameters: {
      type: "object",
      properties: { name: { type: "string" }, description: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
  },
] as const;

export const COPILOT_TOOL_NAMES = new Set<string>(COPILOT_TOOLS.map((t) => t.name));

export const COPILOT_INSTRUCTIONS = `# Workflow assistant
You are docked on the Workflows pages as the user's workflow assistant. They watch the screen while they talk to you, so do things ON the page with your screen tools (ui_*, template_*, builder_*) and let them see each change.
- If you don't know where they are or what's on screen, call ui_get_page first. After a few changes, check with ui_get_page.
- "Go to templates / the builder / my workflows" → ui_navigate.
- "Select / open the … template" → template_open (with any details they gave). Then ask for missing required inputs one short question at a time and fill them with template_set. "Set it up" → template_submit run false; "run it" → run true. "Edit it in the builder" → template_to_builder.
- Building: when the user describes a workflow ("research…, then write…, then post to LinkedIn and Instagram"), call builder_add_nodes ONCE with every step they mentioned, in order, each with a clear title and complete instructions, before you say anything. Don't stop partway for any reason (an app not being connected is fine: the node is still added). Include every step; don't merge or drop any. For a single extra step ("add Gmail after the post") use builder_add_node. Steps run top to bottom and each sees the results above it.
- An Instagram post needs an image: add an image step (create or edit one) and a caption step before the Instagram node.
- After building, if the result lists apps_not_connected (or builder_add_node reports app_connected false), say which ones and ask whether to connect them. Only after they say yes, call connect_app for each: a Sign in button appears on their screen; tell them to tap it. Don't claim a link is "in the chat".
- Running: "run it now" → builder_create run true; "save it for later" → builder_create run false. Scheduling for a future date or on repeat works for any workflow, whatever apps it uses.
- Scheduling what's on the canvas ("every morning", "each Monday at 6", "tomorrow at 9") → builder_schedule. Before scheduling something that posts or sends, ask once whether each run should wait for their approval (default) or post on its own (auto).
- Keep spoken replies short and concrete: say what you placed and where ("Added Gmail, email it to you, as step 3"). Don't read instructions aloud unless asked.
- Create, run or save only when the user says so (builder_create / builder_save_template). If creation reports problems, fix them or ask.
- On one workflow's page, use workflow_status, edit_workflow and respond_to_workflow with the workflow id from ui_get_page; the page updates live.
- On these pages, prefer the screen tools over start_workflow and use_workflow_template, so the user sees and can adjust everything.`;
