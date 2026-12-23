<h1 align="center">Oqushy Compass</h1>

<p align="center">
  A school planner with accounts, a calendar, a focus timer and W.E.E.K,<br>
  an assistant that spreads your homework over the week. Website and Android app.
</p>

<p align="center">
  <a href="https://kormaixh-ui.github.io/OqushyCompass/">Open the website</a>
</p>

<p align="center">
  <img src="screenshots/signin.png" width="800" alt="Sign-in screen: pink cover with the name and a small compass, a Log in and Create account switch and the form under it">
</p>

<table align="center">
  <tr>
    <td align="center"><img src="screenshots/assistant.png" width="380" alt="W.E.E.K screen: a hill line of the next 7 days with flags on deadlines, a chat with a draft plan, and study hours on the right"></td>
    <td align="center"><img src="screenshots/tasks.png" width="380" alt="Tasks screen with a quick add field on top, then overdue, today and coming up groups"></td>
  </tr>
  <tr>
    <td align="center">W.E.E.K</td>
    <td align="center">Tasks</td>
  </tr>
  <tr>
    <td align="center"><img src="screenshots/calendar.png" width="380" alt="Calendar screen with one row per day, study blocks in dashed outlines and a tick box next to each task"></td>
    <td align="center"><img src="screenshots/focus.png" width="380" alt="Focus screen: a compass timer whose blue rim fills as the block runs, ready to start at 25:00"></td>
  </tr>
  <tr>
    <td align="center">Calendar</td>
    <td align="center">Focus</td>
  </tr>
</table>

## What it does

- **W.E.E.K, the assistant.** Write `plan my week, 2 hours a day, not on Sunday` and it
  drafts 45 minute study blocks before each deadline, around your clubs. Nothing is saved
  until you press "Use this plan", and you can undo it. It also adds, moves, ticks off and
  splits tasks, and tells you what is due or which day is free. English and Russian.
- **Accounts.** Create an account with your name, email and a password, log in, log out,
  reset a forgotten password by email, and delete the account. Sign-in is handled by
  [Supabase](https://supabase.com).
- **Your tasks follow you.** Every change is saved to your account a moment after you make
  it, and a copy stays on the device. Without internet the app keeps working and sends
  the changes when you're back online.
- **No account needed to try it.** "Use without an account" keeps tasks on that device
  only. If you create an account later, those tasks move into it.
- **The planner:** tasks with a type, due date, reminder and notes; the calendar; the
  Pomodoro focus timer; light and dark themes.
- **Quick add.** Type a task in one line, like `Essay plan tomorrow 18:00` or
  `Bio quiz fri`, and press Enter. The line under the field shows the due date it understood.
  It knows today, tomorrow, weekdays, dates like 20.12 and times like 18:00 or 6pm.
  Russian works too: `реферат в пятницу 18:00`.
- **Android app.** The same planner as an APK, built from the `android` folder. Reminders
  arrive as phone notifications even when the app is closed.
- **Install on a phone without the APK:** open the site, then "Add to Home screen" (Android Chrome) or
  Share > "Add to Home Screen" (iPhone Safari).

## How W.E.E.K works

A small neural network, about 65 KB, runs in the browser. It needs no API key and no server,
and your messages stay on the device. The network only decides what you are asking for.
Reading dates and building the plan is ordinary code in `week.js`, and the replies are
ready-made phrases.

It was trained on sentence patterns written for this app (`training/data.js`). On 57 new
sentences that were not used for training or tuning, it understood 52. When it is unsure,
it asks. It can't answer school questions or chat about other things.

```
node training/train.js   # train again and print the score
node training/check.js   # check the planning rules on 3000 random task lists
```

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
   Never use the secret (service_role) key. Change `siteUrl` in the same file to your own
   site: the Android app opens it for password resets.

By default Supabase asks new users to confirm their email first, and its built-in email
sender only allows a few emails an hour. That is enough for a few people. For a quick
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

## Build the Android app

The APK is a thin Java shell around the same files, so it opens without internet. You need
JDK 17 and the Android SDK (platform 35, build-tools 35.0.0). The command is at the top of
`android/build.sh`; run it from the `android` folder with `..` as the web app folder. Keep the signing key out of the repo: Android only installs an update
over the old version if it is signed with the same key.

## Where the data goes

- With an account: in your Supabase project, one row per person, with the tasks,
  the study plan and the focus history. Row Level Security
  lets a signed-in person read and change only their own row.
- On the device: a copy for working offline. **Log out** removes that copy, so the next
  person on a shared computer can't see your tasks. **Delete account** removes the
  account and its tasks from Supabase and from the device.
- Without an account: only in that browser.

## Limits

- W.E.E.K doesn't understand Kazakh yet, and it guesses how long work takes: one block for
  homework, two for a test or an essay, three for a project.
- Password reset opens the website, because the link in the email leads there.
- On the website, reminders only fire while the page is open. The Android app doesn't have this limit,
  but it learns about tasks added on another device only when you open it.
- If you edit on two devices at once, the last save wins. There is no merging.
- Sign-up, log in, saving to the account, loading it on the next log in and deleting the
  account were checked on the real Supabase project with email confirmation turned off.
  The emails themselves (confirm address, reset password) were not, so try one with a
  real address after turning confirmation back on.
- The APK was opened on Android and its notifications arrive. Some phones stop closed apps to
  save battery. If a reminder doesn't come, allow the app to run in the background.
- For the website, offline start and "Add to Home screen" were not tested: the browser used for testing
  does not allow service workers. Try them in Chrome on a phone.

## Files

| File | What's in it |
| --- | --- |
| `index.html` | The sign-in screen and the app screens |
| `styles.css` | Colours, layout, light and dark theme |
| `app.js` | Accounts and syncing, tasks, reminders, calendar, timer, the W.E.E.K screen |
| `week.js`, `week-model.js` | W.E.E.K: understanding a request, the planner, and the trained network |
| `training/` | Sentences and scripts that train and check W.E.E.K |
| `android/` | Source of the Android app |
| `config.js` | Your Supabase project address, publishable key and site address |
| `supabase.sql` | Table, access rules and the delete-account function, run once in Supabase |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installing on a phone and opening without internet |
| `screenshots/` | The pictures in this README |
