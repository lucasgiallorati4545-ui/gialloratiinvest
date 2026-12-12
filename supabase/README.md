# LSX accounts setup

Accounts, trading and the leaderboard run on a free Supabase project. The site itself stays on GitHub Pages. Until `config.js` has keys in it, the site keeps working the old way, with the email order form.

Setup takes about 20 minutes and only needs doing once.

## 1. Create the Supabase project

1. Sign up at [supabase.com](https://supabase.com) and create an organization and a project (Free plan). Pick a region near Ohio, such as East US.
2. To make someone a co-owner, go to **Organization settings > Team > Invite** and choose the **Owner** role.
3. In the project, open **SQL Editor > New query**, paste all of [`schema.sql`](schema.sql), and click **Run**.
   - This creates the tables, the trading rules and two scheduled jobs. One pulls prices from `gialloratiinvest.com/data.js` every 10 minutes. The other fills waiting orders at the 9:30 AM market open.
   - To check that it worked, open **Table Editor > prices**. You should see one row for each ticker.

## 2. Turn on Google sign-in

1. Go to the [Google Cloud console](https://console.cloud.google.com/) and create a project, for example "LSX".
2. Set up the OAuth consent screen:
   - Open **APIs & Services > OAuth consent screen**.
   - Choose **External** and set the app name to "LSX".
   - Use only the default scopes: email, profile, openid.
   - Click **Publish app**. Otherwise only test users you list by hand can sign in. These basic scopes don't need Google's review.
3. Create the sign-in credentials:
   - Open **APIs & Services > Credentials > Create credentials > OAuth client ID** and choose **Web application**.
   - Under **Authorized JavaScript origins**, add `https://gialloratiinvest.com`.
   - Under **Authorized redirect URIs**, add `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`. Supabase shows this exact URL on its Google provider page.
4. In Supabase, open **Authentication > Sign In / Providers > Google**. Turn it on and paste in the Client ID and Client Secret.
5. In Supabase, open **Authentication > URL Configuration**:
   - Set **Site URL** to `https://gialloratiinvest.com`.
   - Under **Redirect URLs**, add `https://gialloratiinvest.com/**`. For local testing, also add `http://localhost:8000/**`.

## 3. Connect the site

Put two values into [`../config.js`](../config.js), then push the change:

- **Project URL:** click the green **Connect** button at the top of the Supabase dashboard, or open **Integrations > Data API**. It looks like `https://abcdefghijklmnop.supabase.co`.
- **Publishable key:** open **Project Settings > API Keys** and copy the key that starts with `sb_publishable_`. An older project's legacy "anon" key works too.

Both values are meant to be public: the database rules stop anyone from changing balances directly. Never put a secret key (`sb_secret_...`) or the legacy `service_role` key anywhere in this repo.

## Game rules, and where to change them

| Rule | Default | Where to change it |
| --- | --- | --- |
| Starting cash | $10,000 | `update settings set starting_cash = 25000;` (only affects new players) |
| When orders fill | Next price change for that ticker, or the 9:30 AM Eastern open, whichever is first | the `lsx-market-open` job in `schema.sql` |
| Price source | `https://gialloratiinvest.com/data.js` | `update settings set data_url = '...';` |
| Names shown to others | First name and last initial from Google, which players can change | `set_display_name` |

## Running it

- **Check price syncing:** run `select * from settings;`. `last_sync` should be within the last 10 minutes and `last_sync_error` should be empty.
- **Give someone a do-over:** run `update profiles set cash = start_cash where display_name = '...'; delete from holdings where user_id = '...';`
- **Remove a player:** go to **Authentication > Users** and delete them. Their profile, holdings and orders are deleted too.
- **Don't delete rows from `profiles` in the table editor to remove someone.** Their sign-in still exists, and the next time they sign in they get a fresh profile with starting cash. That's a handy way to reset one player, but it isn't a removal.
- **Pausing:** free projects pause after about a week without database queries, and only someone on the project can restore one from the dashboard (it does not wake up by itself). The `Keep Supabase awake` GitHub Action (`.github/workflows/keep-supabase-awake.yml`) queries the leaderboard every third day to prevent this. It needs no setup, and if it ever fails, the project is probably paused: restore it, then re-run the action from the Actions tab. While paused, Markets and Lucas Capital still work; sign-in and trading don't.
