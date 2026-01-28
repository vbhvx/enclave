# Enclave user flow (adapted from the "Rivet" flow the owner supplied)

The owner supplied a complete user flow written for a product called Rivet (projects, templates, starter kits, deployments, files).
Decision: **adapt it to Enclave**, keeping Enclave's stricter security rules:
passwords stay at **12+ characters with a breach check**, and **creating an organization requires a verified email**
(everything else in the flow's rules applies; verification still does not block using the rest of the app).

## Noun mapping
| Rivet | Enclave |
|---|---|
| project | board (the demo host product, `/app/[org]/boards`) |
| workspace | organization (`/app/[org]/workspaces`) |
| template | starter board or role template (in-app Explore) |
| modules / add-ons | add-ons per organization (Products page): analytics, audit export, isolation console, extra file storage... |
| starter kit (generate + download) | board export: a JSON file of a board and its cards |
| deployment (record one) | isolation run (a recorded check of the deployment's tenant isolation) |
| files | private files (upload, download, delete), per organization |
| API requests, errors, latency, request log | the same, measured on `/api/v1` calls made with API keys |
| Rivet | Enclave |

## Flow and rules (authoritative list)
1 Landing `/` static-feeling marketing page, Sign up + Log in buttons, links to every public page.
2 Public pages: Explore (catalog of templates, modules, add-ons), Pricing (Free + 2 paid tiers; plan buttons go to `/signup?plan=<key>`),
  About (what Enclave is and its principles), Contact (a mailto link built from the form, nothing saved), Documentation
  (quick start, configuration, authentication, API reference, deployment, testing). Every public page ends with a Sign up / Log in call to action.
3 Sign up: name (optional), work email, password (12+ here). A banner shows the chosen plan when `?plan=` is present (free|team|scale only).
  Account is created and logged in immediately; a verification email is sent but does not block. Log in: email + password, Forgot password,
  Sign up, Google/GitHub when configured; a deactivated account gets a **"Reactivate and log in"** button (login does NOT reactivate silently).
  After login: back to the page first requested (`next`), else dashboard, else onboarding if unfinished.
4 Verification: emailed link verifies; a banner in the app lets the user resend. 2FA/OTP after a correct password (authenticator, emailed code, recovery code), enabled later in Security.
  OAuth users are verified. Password recovery signs the user out everywhere. **API keys and emailed codes need a verified email.**
5 Onboarding is forced until finished, 4 steps: (1) profile: name, organization (company), role; (2) preferences: tech stack, theme, email notifications;
  (3) initial configuration: workspace name, region, environment; (4) launch checklist: set up workspace, verify email, create first board,
  create a starter board from a template, create an API key, run the first isolation check. "Finish onboarding" -> dashboard.
6 Dashboard: key numbers (boards, API requests, isolation runs, unread notifications, open conversations), quick actions (New board, Browse templates,
  Create API key, Get help), the Get started checklist, plan usage meters, recent activity.
7 Sections: Dashboard, Explore (search; "Use template" creates a board), Products (enable/disable add-ons; plan-locked ones link to Billing),
  Projects = Boards (create, delete, download export, workspaces page), Analytics (7/14/30/90 days: usage, errors, latency, isolation runs, request log), Files, Notifications, Inbox, User Profile.
8 Account settings (name, language, time zone, theme, notifications, workspaces), Billing + Subscription (simulated), Security (2FA + recovery codes, change password,
  sessions, API keys), Help & Support (searchable articles, ticket form).
9 Lifecycle: Logout -> `/login`. Deactivation: confirm with **password**; signs out everywhere; API keys stop; data kept; login offers reactivation.
  Deletion: confirm with **password**; permanently removes the account, its sole-member orgs, boards, files and API keys; cannot be undone (no grace period).
Rules: logged-out on a protected page -> login then back; unfinished onboarding redirects every page to onboarding (except logout and email verification);
  logged-in user on login/signup -> dashboard; unknown top-level address -> dashboard (logged in) or login (logged out) -- but an org URL you do not belong to
  stays a 404 (so org existence never leaks); API keys + email codes need verified email; destructive actions (archive/delete org, deactivate/delete account) need the password.
