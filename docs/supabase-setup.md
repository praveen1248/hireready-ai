# Supabase setup

HireReady AI uses Supabase for accounts and for storing candidate profiles. Steps 1–4 are required. Step 5 turns on Google sign-in.

Menu names in the Supabase and Google consoles change from time to time, so look for the closest match.

## 1. Create a project and add its keys

1. Create a project at [supabase.com/dashboard](https://supabase.com/dashboard).
2. Open the project's API Keys settings.
3. Copy the project URL and the **publishable** key into `.env.local`. The older `anon` key also works.

```bash
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Both values are sent to the browser, which is safe because Row Level Security protects the data. **Never** put a secret or `service_role` key in a `NEXT_PUBLIC_` variable.

Resume uploads also need two server-only values:

```bash
SUPABASE_SECRET_KEY=sb_secret_...
CRON_SECRET=a-long-random-value
```

- `SUPABASE_SECRET_KEY` is a **secret** key from the same API Keys page. It bypasses Row Level Security, so keep it out of the browser, the repository and screenshots. The older `service_role` key also works.
- `CRON_SECRET` is any random value of at least 16 characters. It protects the [cleanup job](resume-storage-security.md#3-deleting-a-resume-and-cleaning-up-orphans).

Restart `npm run dev` after saving the file.

## 2. Create the table

Open **SQL Editor** in Supabase, paste in the contents of [`supabase/migrations/20261218000000_create_candidate_profiles.sql`](../supabase/migrations/20261218000000_create_candidate_profiles.sql), and run it once.

If you prefer the command line:

```bash
npx supabase init
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Use one method, not both. The second run would fail because the table already exists.

## 3. Allow the app's URLs

Under **Authentication → URL Configuration**:

- **Site URL:** `http://localhost:3000`
- **Redirect URLs:** add `http://localhost:3000/auth/callback**`

When you deploy, change the Site URL to your domain and add `https://YOUR_DOMAIN/auth/callback**`.

## 4. Choose how registration works

Under **Authentication → Sign In / Providers → Email**:

- Set the minimum password length to 8, to match the app.
- **Confirm email on** (recommended): new users must open a link before they can log in. They should open it in the browser they registered with. In another browser the email is still confirmed, but they have to log in by hand.
- **Confirm email off:** new users are signed in immediately. This is convenient for local testing only.

Supabase's built-in email service is for testing. It has a low hourly limit and may only deliver to members of your Supabase organization. Set up custom SMTP before real users register.

### Email links

Confirmation, resend and password reset emails all return to `/auth/callback`, so the redirect URL from step 3 covers them. The default email templates work as they are. Two limits apply to every link:

- It must be opened in the browser that requested it.
- Only the most recent link requested in that browser works.

## 5. Turn on Google sign-in

"Continue with Google" won't work until this is done.

1. In [Google Cloud Console](https://console.cloud.google.com), create or choose a project.
2. Set up the OAuth consent screen: app name, support email, and the `openid`, `email` and `profile` scopes. While the app is in testing mode, add each tester's Google address.
3. Create an **OAuth client ID** of type **Web application**:
   - **Authorized JavaScript origins:** `http://localhost:3000`, plus your production domain later
   - **Authorized redirect URIs:** `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`
4. In Supabase, open **Authentication → Sign In / Providers → Google**. Turn it on, then paste in the client ID and client secret. The secret belongs only in Supabase, never in this repository.

The redirect URI in Google points to Supabase, not to this app. Supabase then returns the user to `/auth/callback`.

## Check that it works

1. Register at `/register`, and confirm the email if that is turned on.
2. Save a profile. A row should appear in **Table Editor → candidate_profiles**.
3. Refresh the page. You should still be signed in with the profile loaded.
4. Edit the profile. `updated_at` should change and `created_at` should not.
5. Log out, then open `/dashboard`. You should be sent to `/login`.
6. Register a second account. Its profile form should be empty.
7. On the login page, choose **Forgot your password?** and request a link. Open it, set a new password, log out, and log in with the new password.
8. Register with Confirm email on, then use **Resend confirmation email**. Only the newest link should work.
9. Log in with Google.

## Troubleshooting

| What you see | Likely cause |
|---|---|
| "Supabase is not configured" in the terminal | `.env.local` is empty, or the dev server wasn't restarted |
| "We couldn't load this page" on the dashboard | The migration in step 2 hasn't been run |
| "Something went wrong on our side" when uploading | `SUPABASE_SECRET_KEY` is missing or is the publishable key, or the dev server wasn't restarted. The terminal says which |
| A Google or email link returns to the home page | The callback URL is missing from step 3 |
| Google shows `redirect_uri_mismatch` | The redirect URI in step 5 doesn't exactly match your project |
| No confirmation email arrives | The built-in email limits described in step 4 |
| A reset link opens "Reset your password" with an error | The link expired, was opened in another browser, or a newer one was requested |
