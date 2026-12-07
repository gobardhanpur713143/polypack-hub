// Load Supabase library from CDN dynamically if not already loaded
(function () {
  const SUPABASE_URL = 'https://xrxnyhzwfgjdjzzfiggo.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_qB91l3OgqNQDxJYRLT9rLA_CY30h8Yt';

  const script = document.createElement('script');
  script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  script.onload = function () {
    if (window.supabase && window.supabase.createClient) {
      window.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      console.log('Supabase client ready');
    }
  };
  document.head.appendChild(script);
})();