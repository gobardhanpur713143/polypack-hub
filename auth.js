// Helper to wait until window.sb is initialized
function getSupabaseClient() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const timer = setInterval(() => {
      attempts++;
      if (window.sb) {
        clearInterval(timer);
        resolve(window.sb);
      } else if (attempts > 60) {
        clearInterval(timer);
        reject(new Error('Supabase connection timed out. Check URL and Public Key in supabase-client.js.'));
      }
    }, 100);
  });
}

// Handle Login
async function handleLoginSubmit(event) {
  event.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const statusEl = document.getElementById('authStatusMsg');

  try {
    if (statusEl) statusEl.textContent = 'Logging in...';
    const sb = await getSupabaseClient();

    const { data, error } = await sb.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      if (statusEl) statusEl.textContent = 'Login failed: ' + error.message;
      return;
    }

    if (data && data.session) {
      if (statusEl) statusEl.textContent = 'Login successful! Redirecting...';
      window.location.href = 'app.html';
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

// Handle Sign Up + Save Role & Department in profiles table
async function handleSignupSubmit(event) {
  event.preventDefault();

  const fullName = document.getElementById('signupName')?.value.trim() || '';
  const email = document.getElementById('signupEmail')?.value.trim() || '';
  const password = document.getElementById('signupPassword')?.value || '';
  const role = document.getElementById('signupRole')?.value || 'operator';
  const department = document.getElementById('signupDepartment')?.value || '';
  const statusEl = document.getElementById('authStatusMsg');

  try {
    if (statusEl) statusEl.textContent = 'Creating account...';
    const sb = await getSupabaseClient();

    const { data, error } = await sb.auth.signUp({
      email: email,
      password: password,
      options: {
        data: {
          full_name: fullName,
          role: role,
          department: department
        }
      }
    });

    if (error) {
      if (statusEl) statusEl.textContent = error.message;
      return;
    }

    const createdUser = data && data.user ? data.user : null;

    if (createdUser && data.session) {
      await sb.from('profiles').upsert({
        id: createdUser.id,
        full_name: fullName,
        role: role,
        department: department || null
      });
      if (statusEl) statusEl.textContent = 'Account created! Redirecting...';
      window.location.href = 'app.html';
      return;
    }

    if (statusEl) {
      statusEl.textContent =
        'Account created! Please check your email to confirm your account, then log in.';
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = err && err.message ? err.message : String(err);
    console.error('Signup error:', err);
  }
}

// Protect private pages like app.html
async function requireAuthAndLoadUser() {
  try {
    const sb = await getSupabaseClient();
    const { data, error } = await sb.auth.getSession();

    if (error || !data.session) {
      window.location.href = 'index.html';
      return null;
    }

    const user = data.session.user;

    let { data: profile } = await sb
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (!profile) {
      const metaName =
        (user.user_metadata && user.user_metadata.full_name) || user.email.split('@')[0];
      const metaRole =
        (user.user_metadata && user.user_metadata.role) || 'operator';
      const metaDept =
        (user.user_metadata && user.user_metadata.department) || null;

      const { data: created } = await sb
        .from('profiles')
        .upsert({
          id: user.id,
          full_name: metaName,
          role: metaRole,
          department: metaDept
        })
        .select()
        .single();

      profile = created;
    }

    if (profile && !profile.email && user.email) {
      profile.email = user.email;
    }

    return { user, profile };
  } catch (err) {
    console.error(err);
    window.location.href = 'index.html';
    return null;
  }
}

// Logout helper
async function handleLogout() {
  try {
    const sb = await getSupabaseClient();
    await sb.auth.signOut();
  } finally {
    window.location.href = 'index.html';
  }
}

function extractPhotoPath(publicUrl) {
  if (!publicUrl || !publicUrl.includes('/portfolio-photos/')) return null;
  const parts = publicUrl.split('/portfolio-photos/');
  if (!parts[1]) return null;
  return decodeURIComponent(parts[1].split('?')[0]);
}

async function handleDeleteOwnAccount() {
  const confirmed = window.confirm(
    'Are you sure you want to permanently delete your profile, uploaded photos, and account? This action cannot be undone.'
  );
  if (!confirmed) return;

  const statusEl = document.getElementById('portfolioStatusMsg');
  if (statusEl) {
    statusEl.textContent = 'Deleting your profile and account...';
  }

  try {
    const sb = await getSupabaseClient();

    if (typeof currentProfileData !== 'undefined' && currentProfileData) {
      const galleryUrls =
        typeof parsePhotoUrls === 'function'
          ? parsePhotoUrls(currentProfileData.work_photos)
          : [];
      const allUrls = [
        ...galleryUrls,
        currentProfileData.avatar_url,
        currentProfileData.cover_url
      ].filter(Boolean);

      const pathsToRemove = allUrls.map(extractPhotoPath).filter(Boolean);
      if (pathsToRemove.length > 0) {
        await sb.storage.from('portfolio-photos').remove(pathsToRemove);
      }
    }

    const { error } = await sb.rpc('delete_own_account');
    if (error) {
      if (statusEl) statusEl.textContent = 'Could not delete account: ' + error.message;
      else alert('Could not delete account: ' + error.message);
      return;
    }

    await sb.auth.signOut();
    alert('Your profile and account have been permanently deleted.');
    window.location.href = 'index.html';
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
    else alert(err.message);
  }
}