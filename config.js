/* LSX accounts config. Leave both values empty to keep the old email order form.
   Fill them in from Supabase > Project Settings > API ("Project URL" and the "anon public" key).
   Both are meant to be public: the database rules in supabase/schema.sql do the protecting. */
window.LSX_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: ""
};
