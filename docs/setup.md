# Setting up Supabase, Vercel, and GitHub

Your accounts, your clicks. About 15 minutes. Never paste a password or a secret key into chat.

## 1. GitHub repo (I can do this)
Public repo `ethanmanco/sunday-line`. I create it and push as ethanmanco, then switch `gh` back to MancoLabs. Vercel needs it to deploy.

## 2. Supabase (database, sign-in, photo storage)
1. Go to supabase.com and sign in (GitHub sign-in as ethanmanco is easiest).
2. **New project**
   - Organization: your personal one (create "Ethan" if asked), Free plan.
   - Name: `sunday-line`.
   - Database password: click Generate, save it in your password manager. You'll type it once in a terminal later.
   - Region: a US region near you, for example East US (Ohio).
3. Wait about 2 minutes for it to start.
4. **Copy two public values** from Project Settings, then API Keys (or Connect):
   - Project URL (looks like `https://abcd1234.supabase.co`)
   - Publishable key (older projects call it the `anon` key)
   These are safe to share; the database rules protect the data. Do **not** copy the secret or `service_role` key anywhere.
5. **Sign-in settings:** Authentication, then Sign In / Providers: make sure Email is on. Magic links work out of the box.
6. **Redirect addresses:** Authentication, then URL Configuration:
   - Site URL: your Vercel address from step 3 (come back after step 3).
   - Redirect URLs: add `http://localhost:3210/**` and `https://<your-vercel-address>/**`.
7. **Link this folder** so I can push database changes. In a terminal in `sunday-line`:
   ```
   npx supabase login
   npx supabase link --project-ref <the part before .supabase.co>
   ```
   `login` opens your browser to approve. `link` asks for the database password from step 2.

Note: the built-in email sender only sends a few sign-in emails per hour. Fine for testing; for real use we add a free sender (Resend) later.

## 3. Vercel (hosting)
1. Go to vercel.com and sign in with GitHub as ethanmanco. Hobby (free) plan is fine for a personal project.
2. **Add New, then Project**, and import `ethanmanco/sunday-line` (after step 1).
3. Leave the defaults (Next.js, root folder). Under Environment Variables add:
   - `NEXT_PUBLIC_SUPABASE_URL` = Project URL
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = publishable key
4. Deploy. You get an address like `sunday-line.vercel.app`. Put it into Supabase step 6.

## 4. Send me
- The Project URL and publishable key (safe to paste).
- Your Vercel address.
- A note that `npx supabase link` finished.

## Meanwhile
I can build accounts and ratings against a local copy of Supabase in Docker, including the security tests, so none of this blocks the work.

## 5. Sign-in email (later, needs a custom email sender)
Supabase only lets you edit the email templates once a custom email sender (SMTP) is set up. Until then:
- The email is Supabase's standard one with a sign-in link. The link works on any device.
- The built-in sender sends only a few emails per hour and may only deliver to people on your Supabase team.

Once a sender (for example Resend) is set up under Authentication, then Emails, then SMTP Settings:
1. For both **Magic link** and **Confirm signup**, set the subject to `Your Sunday Line sign-in code` and paste `supabase/templates/sign_in.html` as the body.
2. Tell me: the site then asks for the 6-digit code by default (it is needed for the installed app on iPhone, where a tapped link opens the browser). `NEXT_PUBLIC_EMAIL_HAS_CODE=0` in Vercel switches back to link-only.

## 6. Turning on accounts in the live site (at your computer)
Done 2026-11-18.
1. Run the two commands in step 2.7 (`npx supabase login`, `npx supabase link ...`).
2. Tell me, and I run `npx supabase db push` to create the tables, then merge the `accounts` branch so the live site gets sign-in and ratings.

## 7. Sign in with Google (13.0)
About 10 minutes. No secret is needed anywhere: the client ID is public.
1. console.cloud.google.com, signed in with the Google account that should own it. Ignore the "free trial is over" banner: this is free and needs no billing account. Use a new project, not "My First Project": click the project name at the top left, **New project**, name `Sunday Line`, no organization, Create. Then pick it, so `Sunday Line` shows at the top.
2. Search for `Google Auth Platform` in the top bar and open it. The first time it shows **Get started**: app name `Sunday Line`, your support email, audience **External**, your contact email, agree, Create. Then open Branding and fill in: home page `https://sundayline.app`, privacy policy `https://sundayline.app/about#privacy`, terms `https://sundayline.app/about#terms`, authorized domain `sundayline.app`. No logo (a logo starts a review). Save.
3. Audience: **Publish app**, then confirm. Left in testing, only test users you list can sign in.
4. Data access: add only `openid` and `.../auth/userinfo.email`.
5. Clients, then Create client: type **Web application**, name `Sunday Line web`.
   - Authorized JavaScript origins: leave empty.
   - Authorized redirect URIs: `https://sundayline.app/auth/google` and `http://localhost:3210/auth/google`.
6. Copy the **client ID** (ends in `.apps.googleusercontent.com`). Ignore the client secret.
7. Supabase, Authentication, Sign In / Providers, Google: turn it on and paste the client ID into Client IDs. Leave "Skip nonce checks" off. If it insists on a client secret, paste Google's there yourself; the site doesn't use it.
8. Send me the client ID (safe to paste). It goes into `lib/config.ts` (`NEXT_PUBLIC_GOOGLE_CLIENT_ID` overrides it), and the button appears.
