// Browser transport for the recovered NutriDesk P1 protocol. No persistent credentials.
export function createSyncClient(fetcher = globalThis.fetch) {
  const prefix = "/api/v1/sync";
  const hex32 = /^[a-f0-9]{32}$/;
  const hex64 = /^[a-f0-9]{64}$/;
  let session = null;
  const fail = (message) => { throw new Error(message); };
  async function request(path, {method = "GET", body, authenticated = true, binary = false} = {}) {
    if (authenticated && !session) fail("session_required");
    const active = session;
    const headers = {Accept: binary ? "application/octet-stream" : "application/json"};
    if (binary && body !== undefined) headers["Content-Type"] = "application/octet-stream";
    if (authenticated) headers.Authorization = `Bearer ${active.token}`;
    if (body !== undefined && !binary) headers["Content-Type"] = "application/json";
    const response = await fetcher(prefix + path, {
      method, headers, cache: "no-store", credentials: "omit", redirect: "error",
      ...(body === undefined ? {} : {body: binary ? body : JSON.stringify(body)})
    });
    if (authenticated && session !== active) fail("session_changed");
    if (response.status === 401 && authenticated) session = null;
    if (!response.ok) {
      const error = new Error(`sync_http_${response.status}`);
      error.status = response.status;
      throw error;
    }
    if (binary) return response;
    const data = await response.json();
    if (authenticated && session !== active) fail("session_changed");
    return data;
  }
  function acceptSession(data) {
    if (!data || !hex64.test(data.token) || !hex32.test(data.workspace) || !Number.isSafeInteger(data.expires_at)) fail("invalid_session");
    session = {token: data.token, workspace: data.workspace, expires_at: data.expires_at};
    return {workspace: session.workspace, expires_at: session.expires_at};
  }
  let authEpoch = 0;
  async function authenticate(path, payload) {
    const epoch = ++authEpoch;
    session = null;
    const data = await request(path, {method:"POST", body:payload, authenticated:false});
    if (epoch !== authEpoch) fail("session_changed");
    return acceptSession(data);
  }
  return Object.freeze({
    challenge(username) {return request("/account/challenge", {method:"POST",body:{username},authenticated:false});},
    register(username, client_salt, credential) {
      if (!hex64.test(client_salt) || !hex64.test(credential)) fail("invalid_credentials");
      return authenticate("/account/register", {username,client_salt,credential});
    },
    login(username, credential) {
      if (!hex64.test(credential)) fail("invalid_credentials");
      return authenticate("/account/login", {username,credential});
    },
    session() {return session ? {workspace:session.workspace,expires_at:session.expires_at} : null;},
    async logout() {
      ++authEpoch;
      const active = session;
      try {if (active) await request("/account/logout",{method:"POST"});}
      finally {if (session === active) session = null;}
    },
    clearSession() {++authEpoch; session = null;},
    async verifySession() {
      const data = await request("/session");
      if (!session || data.workspace !== session.workspace) fail("workspace_mismatch");
      return data;
    },
    linkSource(device) {
      if (!hex32.test(device)) fail("invalid_device");
      return request("/link",{method:"POST",body:{device}});
    },
    async pull(after=0) {
      if (!Number.isSafeInteger(after) || after<0) fail("invalid_cursor");
      const page = await request(`/pull?after=${after}`);
      if (!page || !Array.isArray(page.changes) || page.changes.length>25 ||
          !Number.isSafeInteger(page.cursor) || page.cursor<after || typeof page.more!=="boolean") fail("invalid_pull_response");
      let previous = after;
      for (const change of page.changes) {
        if (!change || !hex32.test(change.id) || typeof change.entity!=="string" ||
            !Number.isSafeInteger(change.version) || change.version<1 ||
            !Number.isSafeInteger(change.sequence) || change.sequence<=previous ||
            typeof change.deleted!=="boolean" || (change.deleted ? change.payload!==null : !change.payload || typeof change.payload!=="object"))
          fail("invalid_pull_response");
        previous=change.sequence;
      }
      if (page.cursor!==previous || (page.more && previous===after)) fail("invalid_pull_response");
      return page;
    },
    async atomicCapability() {
      try {
        const data=await request("/push-atomic");
        return data?.protocol===1 && data.linked===true;
      } catch(error) {
        if(error.status===404 || error.status===405) return false;
        throw error;
      }
    },
    async push(changes, expectedCursor) {
      const atomic=expectedCursor!==undefined;
      if (atomic && (!Number.isSafeInteger(expectedCursor)||expectedCursor<0)) fail("invalid_cursor");
      if (!Array.isArray(changes) || changes.length<1 || changes.length>(atomic?64:10) ||
          new Set(changes.map(c=>c?.operation_id)).size!==changes.length ||
          changes.some(c=>!c || !hex32.test(c.id) || !hex32.test(c.operation_id) ||
            typeof c.entity!=="string" || !Number.isSafeInteger(c.base) || c.base<0 ||
            typeof c.deleted!=="boolean" || (c.deleted ? c.payload!==null : !c.payload?.values || !c.payload?.refs))) fail("invalid_batch");
      const data = await request(atomic?"/push-atomic":"/push",{method:"POST",
        body:atomic?{changes,expected_cursor:expectedCursor}:{changes}});
      if (!Array.isArray(data?.results) || data.results.length!==changes.length ||
          data.results.some((r,i)=>r?.operation_id!==changes[i].operation_id ||
          !["accepted","conflict","invalid_replay"].includes(r.status) ||
          !Number.isSafeInteger(r.version) || r.version<0)) fail("invalid_push_response");
      return data.results;
    },
    async portal(patientId,action,payload) {
      if(!session||!hex32.test(patientId)||!["grant","revoke","plan","entries","photo"].includes(action))fail("invalid_portal_request");
      const active=session, response=await fetcher("/api/v1/portal/clinic/"+patientId+"/"+action,{
        method:action==="entries"?"GET":"POST",headers:{Authorization:"Bearer "+active.token,"Content-Type":"application/json"},
        cache:"no-store",credentials:"omit",redirect:"error",...(payload!==undefined?{body:JSON.stringify(payload)}:{})
      });
      if(session!==active)fail("session_changed");
      if(!response.ok){const error=Error("Portal HTTP "+response.status);error.status=response.status;throw error;}
      return response.json();
    },
    async uploadFile(file) {
      if (!file?.size || file.size > 10 * 1024 * 1024) throw new Error("Selecione um arquivo de até 10 MiB.");
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
        byte => byte.toString(16).padStart(2, "0")).join("");
      const suffix = file.name.toLowerCase().match(/\.[a-z0-9]{1,10}$/)?.[0] || "";
      await request(`/files/${hash}`, {method:"PUT", body:file, binary:true});
      return {hash,suffix};
    },
    async downloadFile(hash) {
      if (!hex64.test(hash)) fail("invalid_file_hash");
      return (await request(`/files/${hash}`,{binary:true})).arrayBuffer();
    }
  });
}
