// 로그인 + 계정 동기화. 로그인하지 않으면 지금처럼 이 브라우저에만 저장한다.
// publishable 키는 공개용이며, 데이터 접근은 Supabase RLS가 본인 행으로 제한한다.
(function () {
  const URL_ = 'https://budfauhblshuttykrxim.supabase.co';
  const KEY = 'sb_publishable_SRjgOCBRySOXyrFyr6mfug_st0DsvKh';
  const DATA = 'jangbomi-v2', META = 'jangbomi-sync', BACKUP = 'jangbomi-backup';
  const sb = window.supabase ? window.supabase.createClient(URL_, KEY) : null;
  const $ = id => document.getElementById(id);
  let user = null, timer = null, chain = Promise.resolve(), note = '';

  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const meta = () => read(META) || {};
  const setMeta = m => localStorage.setItem(META, JSON.stringify(m));
  const status = t => { note = t; const el = $('syncStatus'); if (el) el.textContent = t; };
  const run = fn => (chain = chain.then(fn).catch(e => { console.error(e); status('동기화하지 못했어요. 인터넷 연결을 확인해 주세요.'); }));

  function paint() {
    $('accountButton').textContent = user ? '내 계정' : '로그인';
    $('signedOut').hidden = !!user;
    $('signedIn').hidden = !user;
    $('accountEmail').textContent = user ? user.email : '';
    status(note);
  }
  function apply(data) {
    localStorage.setItem(DATA, JSON.stringify(data));
    window.replaceState(data);
  }
  function backup() {
    const local = localStorage.getItem(DATA);
    if (local) localStorage.setItem(BACKUP, local);
  }
  async function pull() {
    if (!user) return;
    const uid = user.id;
    const { data: row, error } = await sb.from('app_state').select('data,version').eq('user_id', uid).maybeSingle();
    if (error) throw error;
    if (!user || user.id !== uid) return;
    const m = meta();
    if (!row) {
      // 다른 계정의 데이터가 남아 있으면 새 계정에 올리지 않는다.
      if (m.user && m.user !== uid) { backup(); apply(null); }
      setMeta({ user: uid, version: 0, dirty: true });
      return push();
    }
    if (m.user === uid && m.version === row.version) return m.dirty ? push() : status('동기화됨');
    const replaced = (m.user !== uid && !!read(DATA)?.setup) || (m.user === uid && m.dirty);
    if (replaced) backup();
    apply(row.data);
    setMeta({ user: uid, version: row.version, dirty: false });
    status(replaced ? '계정에 저장된 데이터를 불러왔어요. 이 기기의 이전 데이터는 백업해 두었어요.' : '동기화됨');
  }
  async function push() {
    if (!user) return;
    const m = meta(), data = read(DATA);
    if (m.user !== user.id || !data) return;
    const sent = localStorage.getItem(DATA), next = (m.version || 0) + 1;
    const query = m.version
      ? sb.from('app_state').update({ data, version: next, updated_at: new Date().toISOString() }).eq('user_id', user.id).eq('version', m.version)
      : sb.from('app_state').insert({ user_id: user.id, data, version: next });
    const { data: rows, error } = await query.select('version');
    if (error && error.code !== '23505') throw error;
    if (error || !rows.length) return pull(); // 다른 기기에서 먼저 저장함
    const changed = localStorage.getItem(DATA) !== sent;
    setMeta({ user: user.id, version: next, dirty: changed });
    if (changed) queue(); else status('동기화됨');
  }
  function queue() {
    clearTimeout(timer);
    timer = setTimeout(() => run(push), 700);
  }

  // index.html의 모든 저장이 이 함수를 거친다.
  window.store = function (data) {
    localStorage.setItem(DATA, JSON.stringify(data));
    if (!user) return;
    setMeta({ ...meta(), dirty: true });
    queue();
  };

  window.openAccount = () => { paint(); $('account').showModal(); };
  window.signIn = async function (create) {
    if (!sb) return status('로그인 서버를 불러오지 못했어요. 새로고침해 주세요.');
    const email = $('email').value.trim(), password = $('password').value;
    if (!email || password.length < 8) return status('이메일과 8자 이상의 비밀번호를 입력해 주세요.');
    status('확인하는 중…');
    const { data, error } = create
      ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } })
      : await sb.auth.signInWithPassword({ email, password });
    if (error) return status((create ? '가입하지 못했어요: ' : '로그인하지 못했어요: ') + error.message);
    $('password').value = '';
    status(data.session ? '로그인했어요.' : '확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.');
  };
  window.signOut = async function () {
    clearTimeout(timer);
    await run(push);
    if (meta().dirty && !confirm('아직 계정에 저장하지 못한 변경이 있어요. 그래도 로그아웃할까요?')) return;
    if (meta().dirty) backup();
    await sb.auth.signOut({ scope: 'local' });
    // 공용 기기를 위해 이 브라우저의 데이터는 비운다.
    localStorage.removeItem(DATA);
    localStorage.removeItem(META);
    location.reload();
  };
  window.exportData = function () {
    const a = document.createElement('a');
    a.href = window.URL.createObjectURL(new Blob([localStorage.getItem(DATA) || '{}'], { type: 'application/json' }));
    a.download = 'jangbomi-data.json';
    a.click();
  };

  paint();
  if (!sb) return;
  sb.auth.onAuthStateChange((_event, session) => {
    const before = user?.id;
    user = session?.user || null;
    paint();
    // 콜백 안에서 바로 Supabase를 호출하면 교착될 수 있어 다음 틱에 실행한다.
    if (user && user.id !== before) setTimeout(() => run(pull), 0);
  });
  document.addEventListener('visibilitychange', () => {
    if (user) run(document.hidden ? push : pull);
  });
})();
