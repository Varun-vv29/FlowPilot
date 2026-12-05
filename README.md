# FlowPilot

FlowPilot turns a college process described in plain English into a working request form and approval workflow. It is designed for processes such as lab bookings, on-duty requests, and club event permissions.

## Try FlowPilot

Open [FlowPilot](https://flowpilot-hcjh.onrender.com/). The free hosting service may take about a minute to wake after a period of inactivity.

Sign in with one of the shared **Demo sign-in** accounts below:
- **Student**: browse **Workflows**, fill out forms, and track their own submissions and timelines in **My Requests**.
- **Faculty, HOD, Principal**: approve or reject the steps assigned to their role in **Inbox**, submit forms in **Workflows**, and track their own requests in **My Requests**.
- **Admin**: create workflows in **Build**, view all pending requests (with assigned roles) in **Inbox**, inspect every request in **All Requests**, and reject any pending or completed request.

## Demo sign-in

Each row is one **shared** demo identity: everyone using the same login sees the same request history.

| Role | Login ID | Demo password |
| --- | --- | --- |
| Student | `student.demo` | `Campus-Fern-27` |
| Faculty | `faculty.demo` | `Lecture-Maple-48` |
| HOD | `hod.demo` | `Dept-Cedar-63` |
| Principal | `principal.demo` | `Hall-Aster-85` |
| Admin | `admin.demo` | `Office-Birch-94` |

### Walkthrough for judges (about 3 minutes)

1. **Admin creates a workflow.** Sign in as `admin.demo`. On **Build**, click the *Lab booking* sample, then **Build workflow**. Watch the agent trace, then click **Open form**. Log out.
2. **Student submits.** Sign in as `student.demo`. Open **Workflows**, pick the new workflow, fill the form with **hours = 1**, and **Submit**. The request now shows *Waiting for FACULTY* under **My Requests**. Log out.
3. **Assigned staff approves.** Sign in as `faculty.demo`. Open the request in **Inbox** and **Approve**. A receipt appears and the inbox refreshes; with 1 hour the HOD step is skipped, so the request finishes normally (*Booked*). Log out.
4. **Admin overturns the completed request.** Sign in as `admin.demo`. Open **All Requests**, select the request, click **Reject request**, add an optional comment, and confirm the overturn. Log out.
5. **Student sees the rejection and its history.** Sign in as `student.demo`. **My Requests** shows *Rejected by ADMIN*; the timeline still lists the faculty approval and completion, followed by the dated **Admin override**, and the message is now the rejection notice.

Hours over 2 add an HOD approval after Faculty. Admin can also reject a request while it is still waiting for another role from **Inbox** or the detail screen.

## How requests move

A workflow contains a generated form and an ordered list of approval, status, and notification steps. FlowPilot runs the steps from top to bottom. A condition can skip a step when it does not apply, such as requiring HOD approval only for a lab booking longer than two hours.

An approval pauses the request until the assigned role makes a decision. Approval continues to the next step. Rejection ends the request and records who rejected it and any comment. Status steps update the request label. Notification steps draft a message for the requester. An Admin veto can reject any pending or completed request while keeping the original approval history intact.

## Example processes

| Process | Example rule |
| --- | --- |
| Lab booking | Faculty approves a booking; HOD approval is added when the booking exceeds two hours. |
| On-duty request | A class advisor approves; requests longer than two days also go to the HOD. |
| Club event permission | A faculty advisor approves; a budget above ₹10,000 also requires principal approval. |

These are starting prompts. Admins can describe other processes in **Build**. Generated workflows should be reviewed before relying on them for real decisions.

## Run locally

You need Node.js 20 or newer and npm. From the repository root:

```bash
cp .env.example .env
npm run build
NODE_ENV=production npm start
```

Open `http://localhost:3001`. Set `DEMO_ACCOUNTS_ENABLED=true` in `.env`, or nobody can sign in. Set `USE_MOCK_AI=true` for an offline demo without a Gemini API key (cached agent runs and template messages). To generate workflows with Gemini, place your own key in `GEMINI_API_KEY`, set `USE_MOCK_AI=false`, and choose model IDs available to your Google AI Studio project. Keep `.env` private.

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

In the service's **Environment** settings, set `NODE_ENV=production` and `DEMO_ACCOUNTS_ENABLED=true`. Set `USE_MOCK_AI=true` for the built-in AI fallback, or set it to `false` and add `GEMINI_API_KEY` plus model settings from `.env.example` for live generation. Render supplies `PORT`; leave it unset. Save the settings with **rebuild and deploy**. A successful deployment serves the app at `/` and returns JSON at `/api/health`.

The Free Web Service sleeps after 15 minutes without traffic. FlowPilot stores workflows, submissions, and active sessions in memory, so a restart or redeploy clears sessions, restores the original sample data, and removes requests created since the last start.

## Technology

React and Vite provide the interface. Express serves the interface and API from one origin. The Gemini API, through Google's `@google/genai` SDK, generates workflows and drafts requester messages. Built-in fallback responses support a demo without live Gemini calls. Sample data (`mocks/seed.json`) is fictional.

## Admin audit log

Admins can open **Audit Log** to inspect build activity, generated workflow summaries, publication, request decisions, step outcomes, and sign-in/sign-out activity. Filter by category, outcome, account, workspace, dates, or search text; expand an event for details and links to saved workflows or requests. Refresh retrieves new activity.

Generated drafts and published workflows have separate records, so the log distinguishes AI proposals from the final saved selection. Summaries are derived from the actual fields and steps, with cached/mock sources identified. No extra Gemini call is needed.

History covers the current server run and retains the latest 10,000 events. It clears on restart/redeploy, just like other demo data. Draft expiration does not remove retained audit snapshots. Credentials, submitted form values, and message text are excluded.
