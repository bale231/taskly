// Port di src/api/auth.ts della webapp.
// Le chiamate di rete (URL, metodi, header, body) sono identiche all'originale:
// cambia solo lo storage dei token, che qui è asincrono (AsyncStorage).
import { API_URL } from "./config";
import { invalidateCache } from "../utils/apiCache";
import {
  clearTokens,
  getAccessToken,
  getAnyAppCache,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
} from "../services/storage";

// 🔐 Funzione login con JWT
export const login = async (
  username: string,
  password: string,
  rememberMe: boolean = false
) => {
  try {
    const response = await fetch(`${API_URL}/login/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username,
        password,
        remember_me: rememberMe,
      }),
    });

    const data = await response.json();

    if (response.ok) {
      // Un login riuscito può seguire un logout mancato/uno switch account
      // diretto: senza invalidare qui, la cache API (chiave per risorsa, non
      // per utente) poteva ancora restituire per qualche secondo le liste
      // del login precedente.
      invalidateCache();
      invalidateCurrentUserCache();
      return {
        success: true as const,
        accessToken: data.access as string,
        refreshToken: data.refresh as string,
        user: data.user,
        rememberMe: data.remember_me as boolean,
      };
    }

    return {
      success: false as const,
      message: (data.message as string) || "Invalid credentials",
    };
  } catch {
    return { success: false as const, message: "Errore di connessione" };
  }
};

// Singleton refresh: only one refresh at a time, concurrent callers share the promise
let _refreshPromise: Promise<string | null> | null = null;

export async function refreshTokenIfNeeded(): Promise<string | null> {
  if (_refreshPromise) return _refreshPromise;

  _refreshPromise = (async () => {
    const refresh = await getRefreshToken();

    if (!refresh) return null;

    try {
      const res = await fetch(`${API_URL}/token/refresh/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
      });

      if (!res.ok) return null;

      const data = await res.json();

      await setAccessToken(data.access);
      // Save new refresh token if backend uses token rotation
      if (data.refresh) await setRefreshToken(data.refresh);

      return data.access as string;
    } catch (err) {
      console.error("Errore nel refresh del token:", err);
      return null;
    } finally {
      _refreshPromise = null;
    }
  })();

  return _refreshPromise;
}

/**
 * Decodifica il payload di un JWT senza dipendere da atob(),
 * che non esiste in React Native.
 */
function decodeJwtPayload(token: string): { exp?: number } | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;

    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "="
    );

    const chars =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let bits = "";
    for (const c of padded) {
      if (c === "=") continue;
      const idx = chars.indexOf(c);
      if (idx === -1) return null;
      bits += idx.toString(2).padStart(6, "0");
    }

    let json = "";
    for (let i = 0; i + 8 <= bits.length; i += 8) {
      json += String.fromCharCode(parseInt(bits.slice(i, i + 8), 2));
    }

    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * Proactively refresh the access token if it expires within 24 hours.
 * Call this on every app startup to implement sliding expiry:
 * each time the user opens the app, the 30-day refresh window resets.
 */
export async function proactiveTokenRefresh(): Promise<void> {
  const token = await getAccessToken();

  if (!token) return;

  const payload = decodeJwtPayload(token);
  if (!payload?.exp) return; // Malformed token - ignore, 401 will handle it

  const expiresAt = payload.exp * 1000;
  const now = Date.now();
  const twentyFourHours = 24 * 60 * 60 * 1000;

  // Refresh if expired or expiring within 24 hours
  if (expiresAt - now < twentyFourHours) {
    await refreshTokenIfNeeded();
  }
}

// 🔐 Recupero utente corrente tramite JWT
//
// Cache in memoria con TTL breve: getCurrentUserJWT() viene chiamata da
// molti punti indipendenti ravvicinati nel tempo (polling notifiche ogni
// 30s, mount di più schermate, prefetch all'avvio) — senza questa cache
// ognuna di quelle chiamate era una richiesta HTTP separata al backend
// (PythonAnywhere free tier, di fatto un solo worker), che si sommavano
// alle richieste "vere" della UI e contribuivano al lag generale dell'app.
// TTL breve apposta: non deve nascondere per troppo tempo un cambio reale
// (es. logout/login), solo assorbire le richieste concentrate nello stesso
// istante o a pochi secondi di distanza.
const CURRENT_USER_CACHE_TTL_MS = 15_000;
let _currentUserCache: { value: any; expiresAt: number } | null = null;

/**
 * Profilo da usare quando il server non è raggiungibile ma un token c'è.
 * Si preferisce quello salvato dal prefetch (ha i dati reali: username,
 * email, foto); se manca — prima apertura mai andata online — si restituisce
 * comunque un oggetto non nullo, perché ciò che conta per chi chiama è
 * sapere che la sessione esiste, non quali dati contenga.
 *
 * Non si scrive in _currentUserCache: è una risposta di ripiego, e al
 * ritorno della rete deve essere rifatta la richiesta vera.
 */
async function offlineUser(token: string): Promise<any> {
  const cached = await getAnyAppCache<any>("profile");
  return cached ?? { offline: true, token };
}
let _currentUserPromise: Promise<any> | null = null;

export function invalidateCurrentUserCache(): void {
  _currentUserCache = null;
}

export async function getCurrentUserJWT() {
  if (_currentUserCache && _currentUserCache.expiresAt > Date.now()) {
    return _currentUserCache.value;
  }
  // Chiamate concorrenti mentre la prima è già in volo condividono la
  // stessa richiesta, invece di partirne una a testa.
  if (_currentUserPromise) return _currentUserPromise;

  _currentUserPromise = (async () => {
    let token = await getAccessToken();

    if (!token) return null;

    let res: Response;
    try {
      res = await fetch(`${API_URL}/jwt-user/`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      // Server irraggiungibile: NON significa che la sessione non sia più
      // valida. Chi chiama interpreta `null` come "non autenticato" e manda
      // al login, buttando fuori un utente che ha token validi solo perché
      // manca la rete — e rendendo inutile tutta la modalità offline. Si
      // restituisce il profilo salvato in locale: i token restano dove sono
      // e l'app continua a funzionare sui dati in cache.
      return offlineUser(token);
    }

    if (res.status === 401) {
      console.warn("🔁 Token scaduto, provo a rinnovarlo...");
      let newToken: string | null = null;
      try {
        newToken = await refreshTokenIfNeeded();
      } catch {
        // Anche il refresh è fallito per assenza di rete, non perché il
        // refresh token sia stato rifiutato: stessa logica di sopra.
        return offlineUser(token);
      }

      if (!newToken) return null;

      token = newToken;
      try {
        res = await fetch(`${API_URL}/jwt-user/`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
      } catch {
        return offlineUser(token);
      }
    }

    // Un 401 sopravvissuto al refresh significa credenziali davvero non più
    // valide: lì `null` è corretto e il login ci sta. Un 5xx invece è un
    // problema del server, non della sessione.
    if (res.status >= 500) return offlineUser(token);

    if (!res.ok) return null;

    const data = await res.json();
    _currentUserCache = { value: data, expiresAt: Date.now() + CURRENT_USER_CACHE_TTL_MS };
    return data;
  })();

  try {
    return await _currentUserPromise;
  } finally {
    _currentUserPromise = null;
  }
}

// 🔄 Logout locale
export async function logout(): Promise<void> {
  await clearTokens();
  // La cache API (liste/categorie/preferenze) è in memoria, chiave per
  // risorsa e non per utente: senza invalidarla qui, un login successivo
  // con un account diverso poteva ancora vedere per qualche secondo i dati
  // del vecchio account dalla cache, anche con i token già corretti.
  invalidateCache();
  invalidateCurrentUserCache();
}

// 📝 Register
export const register = async (
  username: string,
  email: string,
  password: string
) => {
  const res = await fetch(`${API_URL}/register/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });

  const text = await res.text();

  try {
    return JSON.parse(text);
  } catch {
    return { error: "Server error", html: text };
  }
};

/** Header Authorization con il token corrente, o stringa vuota come nell'originale. */
async function authHeader(): Promise<string> {
  return `Bearer ${(await getAccessToken()) || ""}`;
}

// 🧑‍💻 Update profile
export const updateProfile = async (formData: FormData) => {
  const res = await fetch(`${API_URL}/update-profile-jwt/`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
    },
    body: formData,
  });

  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text || `Errore ${res.status}` };
  }

  if (!res.ok) {
    console.error("updateProfile fallita:", res.status, data);
    return { ...data, ok: false, status: res.status };
  }
  invalidateCurrentUserCache();
  return { ...data, ok: true, status: res.status };
};

// 🔐 Invia reset password
export const resetPassword = async () => {
  const res = await fetch(`${API_URL}/reset-password/`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
  });
  return res.json();
};

// 🔐 Aggiorna password da token
export const updatePassword = async (
  uid: string,
  token: string,
  newPassword: string
) => {
  const res = await fetch(`${API_URL}/reset-password/${uid}/${token}/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: newPassword }),
  });
  return res.json();
};

// ✅ Conferma verifica email da link (usata da VerifyEmail)
export const confirmEmailVerification = async (uid: string, token: string) => {
  const res = await fetch(`${API_URL}/verify-email/${uid}/${token}/`);
  const data = await res.json();
  return { ok: res.ok, data };
};

// 📧 Verifica email
export const sendVerificationEmail = async () => {
  const res = await fetch(`${API_URL}/send-verification-email/`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
  });
  return res.json();
};

// ❌ Elimina account
export const deactivateAccount = async () => {
  const res = await fetch(`${API_URL}/delete-account/`, {
    method: "DELETE",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
  });
  return res.json();
};

// 🎨 Cambia tema
export const updateTheme = async (theme: string) => {
  const res = await fetch(`${API_URL}/update-theme/`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ theme }),
  });
  return res.json();
};

// 🔔 Aggiorna preferenze notifiche push
export const updateNotificationPreferences = async (pushEnabled: boolean) => {
  try {
    const res = await fetch(`${API_URL}/notifications/preferences/`, {
      method: "PATCH",
      headers: {
        Authorization: await authHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ push_notifications_enabled: pushEnabled }),
    });

    if (!res.ok) {
      const errorText = await res.text();
      console.error("Errore risposta:", errorText);
      return { error: `HTTP ${res.status}`, message: errorText };
    }

    return res.json();
  } catch (error) {
    console.error("Errore fetch:", error);
    return { error: "Network error", message: String(error) };
  }
};

// 🔑 Richiesta reset password via email (usata da ForgotPassword)
export const requestPasswordReset = async (email: string) => {
  const response = await fetch(`${API_URL}/password-reset/request/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email }),
  });

  const data = await response.json();
  return { ok: response.ok, data };
};

// 🔑 Conferma reset password da link email (usata da ResetPassword)
export const confirmPasswordReset = async (
  uid: string,
  token: string,
  newPassword: string
) => {
  const response = await fetch(
    `${API_URL}/password-reset/confirm/${uid}/${token}/`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ new_password: newPassword }),
    }
  );

  const data = await response.json();
  return { ok: response.ok, data };
};
