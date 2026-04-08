export const FPL_ENV_NAME = "GeneralReasoning/FPL";

export const PYTHON_TRAIN_FULL = `from openai import OpenAI
from openreward import OpenReward
import json

or_client = OpenReward()
oai_client = OpenAI()
MODEL_NAME = "gpt-5.4"

environment = or_client.environments.get(name="${FPL_ENV_NAME}")
tasks = environment.list_tasks(split="train")
tools = environment.list_tools(format="openai")

example_task = tasks[0]
with environment.session(task=example_task) as session:
    rollout = or_client.rollout.create(
        run_name="FPL-train-quickstart",
        rollout_name="example_task",
        environment="${FPL_ENV_NAME}",
        split="train",
        print_messages=True
    )

    prompt = session.get_prompt()
    input_list = [{"role": "user", "content": prompt[0].text}]
    rollout.log_openai_response(input_list[0])
    finished = False

    while not finished:
        response = oai_client.responses.create(
            model=MODEL_NAME,
            tools=tools,
            input=input_list
        )
        rollout.log_openai_response(response)

        input_list += response.output

        for item in response.output:
            if item.type == "function_call":
                tool_result = session.call_tool(item.name, json.loads(str(item.arguments)))

                reward = tool_result.reward
                finished = tool_result.finished

                tool_result_item = {
                    "type": "function_call_output",
                    "call_id": item.call_id,
                    "output": tool_result.blocks[0].text
                }
                input_list.append(tool_result_item)
                rollout.log_openai_response(tool_result_item, reward=reward, is_finished=finished)

                if tool_result.finished:
                    finished = True
                    break

    or_client.rollout.close()`;

export const SAMPLE_MINIMAL = `from openreward import OpenReward

or_client = OpenReward()
env = or_client.environments.get(name="${FPL_ENV_NAME}")
tasks = env.list_tasks(split="train")
print(len(tasks), "training tasks")`;

export const TRAIN_SNIPPET = `tasks = environment.list_tasks(split="train")
tools = environment.list_tools(format="openai")
example_task = tasks[0]

with environment.session(task=example_task) as session:
    rollout = or_client.rollout.create(
        run_name="FPL-train-quickstart",
        rollout_name="example_task",
        environment="${FPL_ENV_NAME}",
        split="train",
        print_messages=True,
    )
    # … drive the agent loop (see Python tab)`;

export const API_ENDPOINT_NOTE = `Use the OpenReward Python SDK or HTTP API against your deployment.

Typical flow:
• Resolve the environment by name (${FPL_ENV_NAME})
• Create or bind a session for a task (split + index or task object)
• List tools in OpenAI tool format for your model provider
• Step the environment with tool calls until the episode finishes

Official reference: https://docs.openreward.ai/`;

export const OPENAI_LOOP_FOCUS = `while not finished:
    response = oai_client.responses.create(
        model=MODEL_NAME,
        tools=tools,
        input=input_list,
    )
    rollout.log_openai_response(response)
    input_list += response.output

    for item in response.output:
        if item.type == "function_call":
            tool_result = session.call_tool(
                item.name,
                json.loads(str(item.arguments)),
            )
            tool_result_item = {
                "type": "function_call_output",
                "call_id": item.call_id,
                "output": tool_result.blocks[0].text,
            }
            input_list.append(tool_result_item)
            rollout.log_openai_response(
                tool_result_item,
                reward=tool_result.reward,
                is_finished=tool_result.finished,
            )
            if tool_result.finished:
                finished = True
                break`;

export const BIBTEX = `@dataset{GRFPL,
  author    = {General Reasoning Inc. Team},
  title     = {FPL},
  year      = {2026},
  publisher = {OpenReward},
  url       = {https://openreward.ai/GeneralReasoning/FPL}
}`;

export const FPL_TOOLS = [
  "list_players",
  "make_initial_transfers",
  "make_transfer",
  "set_captain",
  "pick_starting_xi",
  "view_current_squad",
  "play_chip",
  "list_fixtures",
  "next_gameweek",
] as const;
