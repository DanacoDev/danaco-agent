---
name: workflow
description: Workflows for repeating work. The main agent and the consultant list, create, update, pause, and run workflows. A workflow has a title, a description, and a graph of nodes.
version: 1.0.0
---

args action. Use list, create, update, pause, resume, delete, or run.

list: no other args.
create: title and description are required. description says what the workflow does, when it runs, and what the result should be. trigger_kind is manual or schedule. A schedule also uses trigger_interval (5min, 15min, 30min, hourly, daily, weekly, monthly) and schedule_time (YYYY-MM-DD HH:MM). nodes is a list. Each node has node_key, type, title, and config. type is trigger, agent, skill, mcp, condition, merge, human, or end. An agent node uses config agent and instruction. A skill node uses config skill. An mcp node uses config server and tool. A condition node uses config op (contains, success, failed, empty, not_empty) and value when op is contains. edges is a list. Each edge has from_key, to_key, and condition. A condition node uses yes and no on its edges. After create, list the workflows and read the new id.
update: id, plus any of title, description, active, trigger_kind, trigger_interval, schedule_time, nodes, edges. Passing nodes or edges replaces the graph. Keep the title and description current.
pause: id. The workflow stays and does not run on its schedule.
resume: id. Turns a paused workflow back on.
delete: id. Use it only when the user names that workflow and asks you to remove it.
run: id. Starts one run now.

A task runs once. Repeating work, a pipeline, or "every Monday" is a workflow, not a task. Do not put a workflow on the task list. Do not create a task from a workflow. Human review stays inside the workflow as a human node. The user approves that step on the Workflows tab. The same graph is edited in chat and in the visual editor.
