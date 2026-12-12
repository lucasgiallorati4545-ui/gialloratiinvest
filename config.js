/* LSX accounts config. Leave both values empty to keep the old email order form.
   Fill them in from Supabase: the green "Connect" button shows the Project URL, and
   Project Settings > API Keys has the Publishable key (sb_publishable_...). Never use a secret key here.
   Both are meant to be public: the database rules in supabase/schema.sql do the protecting. */
window.LSX_CONFIG = {
  supabaseUrl: "https://lrepehethnoeanosbgji.supabase.co",
  supabaseAnonKey: "sb_publishable_nHVIe6D5vNRbatjTJA4zqg_nJuvgYAR"
};
