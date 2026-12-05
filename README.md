# FlowPilot

FlowPilot turns a college process described in plain English into a working request form and approval workflow. It is designed for processes such as lab bookings, on-duty requests, and club event permissions.

## Try FlowPilot

Open [FlowPilot](https://flowpilot-hcjh.onrender.com/). The free hosting service may take about a minute to wake after a period of inactivity.

1. Open **Build** and describe the information a requester must provide, who approves the request, any conditions, and the final status or notification. The sample prompts provide examples.
2. Select **Build workflow**. FlowPilot creates form fields and ordered steps, checks the workflow, and shows its activity and resulting form.
3. Open **Workflows**, choose a workflow, complete its form, and submit a request.
4. Open the request to see its current status, submitted information, and timeline. Use **Refresh** to see later decisions.
5. Choose an approver role in the header and open **Inbox** to approve or reject a request waiting for that role. Comments can be added to a decision.

The role picker selects the approval inbox displayed in the current version. Student has no approval inbox. Account sign-in and role permissions are not present in the current app.

## How requests move

A workflow contains a generated form and an ordered list of approval, status, and notification steps. FlowPilot runs the steps from top to bottom. A condition can skip a step when it does not apply, such as requiring HOD approval only for a lab booking longer than two hours.

An approval pauses the request until the selected role makes a decision. Approval continues to the next step. Rejection ends the request and records who rejected it and any comment. Status steps update the request label. Notification steps can produce a message for the requester. The request detail page keeps the full timeline, including skipped steps and decisions.

The **Workflows** tab contains the available workflows, their forms, and their submissions. The **Inbox** contains requests currently waiting for the selected approver role. The **Build** tab shows the workflow generator and the steps it took to produce a workflow.

## Example processes

| Process | Example rule |
| --- | --- |
| Lab booking | Faculty approves a booking; HOD approval is added when the booking exceeds two hours. |
| On-duty request | A class advisor approves; requests longer than two days also go to the HOD. |
| Club event permission | A faculty advisor approves; a budget above ₹10,000 also requires principal approval. |

These are starting prompts. You can describe another process in Build. Generated workflows should be reviewed before relying on them for real decisions.

## Run locally

You need Node.js 20 or newer and npm. From the repository root:

```bash
cp .env.example .env
npm run build
NODE_ENV=production npm start
```

Open `http://localhost:3001`. Set `USE_MOCK_AI=true` in `.env` for a demo without a Gemini API key. To generate workflows with Gemini, place your own key in `GEMINI_API_KEY`, set `USE_MOCK_AI=false`, and choose model IDs available to your Google AI Studio project. The backend uses the key. Keep `.env` private.

## Host the site for free

FlowPilot uses one Render **Free Web Service** for the React site and Express API. Connect the repository in Render and use these settings:

| Render setting | Value |
| --- | --- |
| Branch | `main` |
| Root directory | Leave blank |
| Build command | `npm run build` |
| Start command | `npm start` |
| Instance | Free |
| Health check path | `/api/health` |

In the service's **Environment** settings, set `NODE_ENV=production` and `VITE_USE_MOCKS=false`. Set `USE_MOCK_AI=true` for the built-in AI fallback, or set it to `false` and add `GEMINI_API_KEY` plus model settings from `.env.example` for live generation. Render supplies `PORT`; leave it unset. Save the settings with **rebuild and deploy**. A successful deployment serves the app at `/` and returns JSON at `/api/health`.

The Free Web Service sleeps after 15 minutes without traffic. FlowPilot stores workflows and requests in memory, so a restart or redeploy restores the original sample data and removes requests created since the last start. Its in-memory design makes the hosted site suitable for a demonstration.

## Technology

React and Vite provide the interface. Express serves the interface and API from one origin. The Gemini API, through Google's `@google/genai` SDK, generates workflows and drafts requester messages. Built-in fallback responses support a demo without live Gemini calls. Sample data is fictional.
