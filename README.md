<h1 align="center">Oqushy Compass</h1>

<p align="center">
  A school planner with accounts: your tasks, your week and a focus timer,<br>
  on every device where you log in. It installs on a phone like an app.
</p>

<p align="center">
  <img src="screenshots/signin.jpg" width="800" alt="Sign-in screen: pink cover with the name and a compass on the left, Log in and Create account tabs on the right">
</p>

<table align="center">
  <tr>
    <td align="center"><img src="screenshots/tasks.jpg" width="250" alt="Tasks screen with overdue, today and coming up groups"></td>
    <td align="center"><img src="screenshots/week.jpg" width="250" alt="Week screen on a phone, one row per day"></td>
    <td align="center"><img src="screenshots/focus.jpg" width="250" alt="Focus screen on a phone with the compass timer"></td>
  </tr>
  <tr>
    <td align="center">Tasks</td>
    <td align="center">Week</td>
    <td align="center">Focus</td>
  </tr>
</table>

## What it does

- **Accounts.** Create an account with your name, email and a password, log in, log out,
  reset a forgotten password by email, and delete the account. Sign-in is handled by
  [Supabase](https://supabase.com).
- **Your tasks follow you.** Every change is saved to your account a moment after you make
  it, and a copy stays on the device. Without internet the app keeps working and sends
  the changes when you're back online.
- **No account needed to try it.** "Use without an account" keeps tasks on that device
  only. If you create an account later, those tasks move into it.
- **The planner:** tasks with a type, due date, reminder and notes; the week view; the
  Pomodoro focus timer; light and dark themes. Same as the website version.
- **Install on a phone:** open the site, then "Add to Home screen" (Android Chrome) or
  Share > "Add to Home Screen" (iPhone Safari).

## Set up Supabase (about 10 minutes, free)

The app works without this, but only in "without an account" mode.

1. Make a free project at [supabase.com](https://supabase.com).
2. In the project, open **SQL Editor**, paste everything from `supabase.sql` and run it.
   It creates one table for the planners and the rules that keep each person's data
   private, plus the function behind "Delete account".
3. Open **Authentication > URL Configuration**. Set **Site URL** to where the app runs,
   and add the same address to **Redirect URLs**. For testing on your computer that is
   `http://localhost:8000/`; after you publish it, add the GitHub Pages address too.
   The confirmation and password-reset emails send people back to these addresses.
4. Open **Project Settings > API Keys** and copy the **Project URL** and the
   **publishable (anon) key** into `config.js`. That key is safe to have in the page.
   Never use the secret (service_role) key.

By default Supabase asks new users to confirm their email first, and its built-in email
sender only allows a few emails an hour. That is fine for a class demo. For a quick
test you can switch off email confirmation under **Authentication > Sign In / Providers > Email**.

## Run it on your computer

Serve the folder (opening `index.html` straight from the disk breaks sign-in links):

```
python -m http.server 8000
```

and go to `http://localhost:8000`.

## Put it online

Push the folder to a GitHub repo and turn on **Settings > Pages** (deploy from the
branch root). Then add the Pages address to the Supabase **Redirect URLs** (step 3).

## Where the data goes

- With an account: in your Supabase project, one row per person. Row Level Security
  lets a signed-in person read and change only their own row.
- On the device: a copy for working offline. **Log out** removes that copy, so the next
  person on a shared computer can't see your tasks. **Delete account** removes the
  account and its tasks from Supabase and from the device.
- Without an account: only in that browser.

## Limits

- Reminders only fire while the app is open. A web app has no way to wake itself up.
- If you edit on two devices at once, the last save wins. There is no merging.
- Sign-up, log in, saving to the account, loading it on the next log in and deleting the
  account were checked on the real Supabase project with email confirmation turned off.
  The emails themselves (confirm address, reset password) were not, so try one with a
  real address after turning confirmation back on.
- Offline start and "Add to Home screen" were not tested: the browser used for testing
  does not allow service workers. Try them in Chrome on a phone.

## Files

| File | What's in it |
| --- | --- |
| `index.html` | The sign-in screen and the four app screens |
| `styles.css` | Colours, layout, light and dark theme |
| `app.js` | Accounts and syncing, tasks, reminders, week view, timer |
| `config.js` | Your Supabase project address and publishable key |
| `supabase.sql` | Table, access rules and the delete-account function, run once in Supabase |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installing on a phone and opening without internet |
| `screenshots/` | The pictures in this README |
