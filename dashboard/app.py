import os
import requests
import gradio as gr

API_URL = os.getenv("ALEXA_API_URL", "").rstrip("/")
ADMIN_TOKEN = os.getenv("ALEXA_ADMIN_TOKEN", "")

def submit_task(title, instructions):
    if not API_URL or not ADMIN_TOKEN:
        return "Configure ALEXA_API_URL and ALEXA_ADMIN_TOKEN in private dashboard secrets."
    try:
        response = requests.post(
            f"{API_URL}/tasks",
            headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
            json={"title": title, "instructions": instructions},
            timeout=120,
        )
        data = response.json()
        if not response.ok:
            return f"Request failed ({response.status_code}): {data.get('error', 'Unknown error')}"
        return data.get("result", str(data))
    except requests.RequestException as exc:
        return f"Connection error: {exc}"

with gr.Blocks(title="ALEXA Phoenix") as demo:
    gr.Markdown("# ALEXA Phoenix\nAgency task dashboard — starter edition")
    title = gr.Textbox(label="Task title", placeholder="Research a product idea")
    instructions = gr.Textbox(label="Task instructions", lines=8, placeholder="Describe the task and expected output.")
    run = gr.Button("Submit task", variant="primary")
    output = gr.Markdown()
    run.click(submit_task, inputs=[title, instructions], outputs=output)

if __name__ == "__main__":
    demo.launch()
