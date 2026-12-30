// Account-scoped sync. The publishable key is not an admin credential.
// app_state is protected by own-row RLS. No credentials or private data in source.
(function(){
  'use strict';
  const URL_='https://budfauhblshuttykrxim.supabase.co', KEY='sb_publishable_SRjgOCBRySOXyrFyr6mfug_st0DsvKh';
  const DATA='jangbomi-v2', META='jangbomi-sync-v3', BACKUP='jangbomi-backup-v3';
  const sb=window.supabase?.createClient(URL_,KEY), $=id=>document.getElementById(id);
  let user=null, timer=null, chain=Promise.resolve(), conflict=null, ready=false, busy=false, signingOut=false, note='이 기기에 저장';
  const read=k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}};
  const write=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
  const meta=()=>read(META)||{};
  const empty=()=>({weekday:6,items:[],logs:[],demo:false,setup:false,categoryOverrides:{},customCategories:[]});
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const canon=x=>Array.isArray(x)?x.map(canon):object(x)?Object.fromEntries(Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>[k,canon(x[k])])):x;
  const eq=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
  const valid=x=>object(x)&&Array.isArray(x.items)&&Array.isArray(x.logs)&&typeof x.setup==='boolean';
  const meaningful=x=>valid(x)&&(x.setup||x.items.length||x.logs.length||['buyPlan','pantryNotes','fridgeReview','foodFavorites','dailyRows','dailyMarks'].some(k=>x[k]?.length));
  const norm=x=>String(x).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  const named=['items','buyPlan','pantryNotes','fridgeReview','dailyRows','foodFavorites'];
  const arrayKey=(path,v)=>named.includes(path.at(-1))?norm(v.name):path.at(-1)==='logs'?norm(v.name)+'|'+v.date:path.at(-1)==='dailyMarks'?v.id+'|'+v.date:['history','customCategories'].includes(path.at(-1))?String(v):null;
  function merge(base,local,remote,path=[],conflicts=[]){
    if(eq(local,remote))return local;
    if(eq(base,local))return remote;
    if(eq(base,remote))return local;
    if(Array.isArray(local)&&Array.isArray(remote)&&(Array.isArray(base)||base===undefined)){
      const vals=[...(base||[]),...local,...remote], keys=vals.map(v=>arrayKey(path,v));
      if(keys.every(k=>k!==null)){
        const maps=[base||[],local,remote].map(arr=>new Map(arr.map(v=>[arrayKey(path,v),v])));
        if(maps.every((m,i)=>m.size===[base||[],local,remote][i].length)){
          return [...new Set(keys)].map(k=>merge(maps[0].get(k),maps[1].get(k),maps[2].get(k),[...path,k],conflicts)).filter(v=>v!==undefined);
        }
      }
    }
    if(object(local)&&object(remote)&&(object(base)||base===undefined)){
      const result=Object.create(null);
      for(const key of new Set([...Object.keys(base||{}),...Object.keys(local),...Object.keys(remote)])){
        const value=merge(base?.[key],local[key],remote[key],[...path,key],conflicts);
        if(value!==undefined)result[key]=value;
      }
      return result;
    }
    conflicts.push(path.join('.'));return remote;
  }
  function status(t){note=t;$('syncStatus').textContent=t;$('syncBadge').textContent=conflict?'목록 확인 필요':user?t:'이 기기에 저장';}
  function paint(){
    $('accountButton').textContent=user?'내 계정':'로그인';
    $('signedOut').hidden=!!user;$('signedIn').hidden=!user;
    $('accountEmail').textContent=user?.email||'';
    $('syncConflict').hidden=!conflict;
    const b=read(BACKUP),canRestore=!!user&&b?.owner===user.id&&valid(b.local)&&!eq(b.local,read(DATA));
    $('backupButton').hidden=!user||b?.owner!==user.id;
    $('restoreButton').hidden=!canRestore;$('restoreInfo').hidden=!canRestore;
    $('restoreInfo').textContent=canRestore?'이전 기기 백업: 장보기 계획 '+(b.local.buyPlan?.length||0)+'개 · 재고 메모 '+(b.local.pantryNotes?.length||0)+'개 · 품목 '+b.local.items.length+'개':'';
    status(note);
  }
  function saveBackup(owner,local,remote,reason){write(BACKUP,{owner,local,remote,reason,date:new Date().toISOString()});}
  function applyData(data){write(DATA,data);window.replaceState(data);}
  function run(fn){
    const job=chain.then(fn).catch(e=>{console.error('장보미 동기화 실패',e.message||e);status('동기화 실패 · 기기 데이터는 유지했어요. 다시 시도해 주세요.');});
    chain=job;return job;
  }
  const still=uid=>user?.id===uid&&!signingOut;
  async function fetchRow(uid){
    const {data,error}=await sb.from('app_state').select('data,version').eq('user_id',uid).maybeSingle();
    if(error)throw error;if(data&&!valid(data.data))throw Error('저장된 데이터 형식 확인 필요');return data;
  }
  async function commit(uid,version,data,expected){
    const next=Number(version||0)+1;
    if(!still(uid))return null;
    const query=version?sb.from('app_state').update({data,version:next,updated_at:new Date().toISOString()}).eq('user_id',uid).eq('version',version):sb.from('app_state').insert({user_id:uid,data,version:next});
    const {data:rows,error}=await query.select('version');
    if(!still(uid))return null;
    if(error&&error.code!=='23505')throw error;
    if(error||!rows?.length)return false;
    // Preserve a newer local edit made while this request was in flight.
    write(META,{user:uid,version:next,base:data});
    const latest=read(DATA);if(eq(latest,expected)){if(!eq(expected,data))applyData(data);}else if(!eq(expected,data)){const conflicts=[],combined=merge(expected,latest,data,[],conflicts);if(conflicts.length){showConflict(uid,{version:next,data},latest,'저장 중 동시 수정');return true;}applyData(combined);}
    ready=true;return true;
  }
  function showConflict(uid,row,local,reason){
    saveBackup(uid,local,row.data,reason);
    conflict={uid,version:row.version,local,remote:row.data};
    ready=false;status('두 기기 목록 확인이 필요해요. 기존 목록은 백업했어요.');paint();
    if(!$('accountDialog').open)$('accountDialog').showModal();
  }
  async function sync(force=false){
    if(!user||!sb||signingOut||busy)return;
    if(!force&&(document.hidden||document.activeElement?.matches('input,textarea,select')||$('receipt')?.open))return;
    if(conflict){status('목록을 선택하거나 백업한 뒤 동기화해 주세요.');return;}
    busy=true;const uid=user.id;
    try{
      for(let attempt=0;attempt<4;attempt++){
        status('동기화 중…');
        const row=await fetchRow(uid);if(!still(uid))return;
        let m=meta(),local=read(DATA)||empty();if(!read(DATA))write(DATA,local);
        if(m.user&&m.user!==uid){
          saveBackup(m.user,local,null,'다른 계정 로그인');
          local=empty();applyData(local);write(META,{});m={};
        }
        if(!row){
          // No remote row: only upload the current device after explicit account sign-in.
          const done=await commit(uid,0,local,local);if(done===null)return;if(!done)continue;
          if(conflict)return;if(!eq(read(DATA),local)){queue();return;}
          status('동기화됨');return;
        }
        const remote=row.data;
        if(!m.user||m.user!==uid||!valid(m.base)){
          if(meaningful(local)&&!eq(local,remote)){showConflict(uid,row,local,'처음 다른 기기와 연결');return;}
          write(META,{user:uid,version:row.version,base:remote});
          if(!eq(local,remote))applyData(remote);
          ready=true;status('동기화됨');return;
        }
        if(eq(local,remote)){
          write(META,{user:uid,version:row.version,base:remote});ready=true;status('동기화됨');return;
        }
        if(eq(local,m.base)){
          write(META,{user:uid,version:row.version,base:remote});applyData(remote);ready=true;status('동기화됨');return;
        }
        let merged=local;
        if(!eq(remote,m.base)){
          const conflicts=[];merged=merge(m.base,local,remote,[],conflicts);
          if(conflicts.length){showConflict(uid,row,local,'동시 수정 충돌');return;}
        }
        const done=await commit(uid,row.version,merged,local);if(done===null)return;if(!done)continue;
        if(conflict)return;if(!eq(read(DATA),merged)){queue();return;}
        status('동기화됨');return;
      }
      status('다른 기기에서 수정 중이에요. 잠시 후 다시 동기화합니다.');queue();
    }finally{busy=false;}
  }
  function queue(){clearTimeout(timer);timer=setTimeout(()=>run(()=>sync(true)),600);}
  window.store=function(data){write(DATA,data);if(user){if(conflict){conflict.local=data;status('수정 내용은 이 기기에 보관했어요. 목록 선택이 필요해요.');}else{status('기기에 저장 · 계정 동기화 대기');queue();}}};
  window.openAccount=()=>{paint();$('accountDialog').showModal();};
  window.syncNow=()=>run(()=>sync(true));
  window.signIn=async function(create){
    if(!sb)return status('로그인 서버를 불러오지 못했어요. 새로고침해 주세요.');
    const email=$('email').value.trim(),password=$('password').value;
    if(!email||!email.includes('@')||password.length<8)return status('이메일과 8자 이상의 비밀번호를 입력해 주세요.');
    status('확인하는 중…');
    try{
      const {data,error}=create?await sb.auth.signUp({email,password,options:{emailRedirectTo:'https://jangbomi.vercel.app/'}}):await sb.auth.signInWithPassword({email,password});
      if(error){status(create?'계정 생성에 실패했어요. 이메일이나 기존 계정을 확인해 주세요.':'로그인에 실패했어요. 이메일·비밀번호 또는 이메일 인증을 확인해 주세요.');return;}
      $('password').value='';
      if(!data.session)status('확인 메일을 보냈어요. 이메일에서 확인한 뒤 로그인하세요.');
      else status('로그인 성공 · 목록을 확인하는 중…');
    }catch(e){status('인증 서버 연결에 실패했어요. 다시 시도해 주세요.');}
  };
  window.resolveConflict=function(useLocal){
    return run(async()=>{
      if(!conflict||!user||conflict.uid!==user.id)return;
      const uid=user.id,current=read(DATA)||empty(),row=await fetchRow(uid);
      if(!row||!still(uid))return;
      if(row.version!==conflict.version){showConflict(uid,row,current,'선택 전 계정 목록 변경');return;}
      if(useLocal&&!confirm('이 기기의 목록을 계정에 저장할까요? 기존 계정 목록은 이 기기에 백업합니다.'))return;
      saveBackup(uid,current,row.data,'목록 선택 전');
      if(useLocal){
        const done=await commit(uid,row.version,current,current);
        if(!done){const newer=await fetchRow(uid);if(newer)showConflict(uid,newer,current,'다른 기기 목록 변경');return;}
      }else{write(META,{user:uid,version:row.version,base:row.data});applyData(row.data);}
      conflict=null;ready=true;status('동기화됨');paint();
    });
  };
  const download=(data,filename)=>{const a=document.createElement('a');a.href=window.URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=filename;a.click();setTimeout(()=>window.URL.revokeObjectURL(a.href),3000);};
  window.exportData=()=>download(read(DATA)||empty(),'jangbomi-data.json');
  window.exportConflict=()=>{if(conflict?.uid===user?.id)download({local:read(DATA),account:conflict.remote},'jangbomi-two-lists.json');};
  window.exportBackup=()=>{const b=read(BACKUP);if(user&&b?.owner===user.id)download(b,'jangbomi-previous-backup.json');};
  window.restoreBackup=function(){
    return run(async()=>{
      const b=read(BACKUP),uid=user?.id;
      if(!uid||b?.owner!==uid||!valid(b.local))return status('복원할 수 있는 이전 기기 백업이 없어요.');
      const restored=b.local, current=read(DATA)||empty(),row=await fetchRow(uid);
      if(!row||!still(uid))return;
      if(!confirm('기존 백업의 장보기 계획 '+(restored.buyPlan?.length||0)+'개와 재고 메모 '+(restored.pantryNotes?.length||0)+'개를 복원할까요? 현재 계정 목록도 별도 백업합니다.'))return;
      // Compare-and-swap prevents unnoticed replacement of concurrent changes.
      write('jangbomi-pre-restore-v3',{owner:uid,local:current,remote:row.data,date:new Date().toISOString()});
      const done=await commit(uid,row.version,restored,current);
      if(!done){status('다른 기기에서 목록이 변경됐어요. 다시 확인해 주세요.');return;}
      conflict=null;ready=true;status('이전 목록 복원 · 동기화됨');paint();
    });
  };
  window.signOut=async function(){
    if(!user||!sb)return;
    clearTimeout(timer);await run(()=>sync(true));
    const m=meta();
    if(conflict||!ready||m.user!==user.id||!eq(read(DATA),m.base)){status('동기화되지 않은 변경이 있어요. 백업하고 목록을 동기화한 뒤 로그아웃해 주세요.');return;}
    signingOut=true;
    try{const {error}=await sb.auth.signOut({scope:'local'});if(error)throw error;localStorage.removeItem(DATA);localStorage.removeItem(META);user=null;ready=false;conflict=null;window.replaceState(empty());status('로그아웃했어요. 계정에 목록이 저장돼 있어요.');paint();}
    catch(e){status('로그아웃하지 못했어요. 다시 시도해 주세요.');}
    finally{signingOut=false;}
  };
  window.addEventListener('storage',e=>{
    if(e.storageArea&&e.storageArea!==localStorage)return;
    // A cross-tab logout/clear removes DATA. Do not leave the old list on screen
    // or let an in-flight sync restore it after the device was cleared.
    if((e.key===DATA&&e.newValue===null)||e.key===null){
      if(!valid(read(DATA))){
        clearTimeout(timer);user=null;ready=false;conflict=null;
        window.replaceState(empty());status('다른 탭에서 목록이 지워졌어요. 필요하면 다시 로그인해 주세요.');paint();
      }
      return;
    }
    if(e.key===DATA&&e.newValue){const d=read(DATA);if(valid(d)&&!document.activeElement?.matches('input,textarea,select'))window.replaceState(d);}
    if(e.key===BACKUP&&user)paint();
  });
  paint();if(!sb){status('로그인 서버 초기화 실패 · 기기 저장은 계속 사용할 수 있어요.');return;}
  sb.auth.onAuthStateChange((_event,session)=>{
    const before=user?.id;user=session?.user||null;
    if(before!==user?.id){ready=false;conflict=null;}
    paint();
    if(user&&before!==user.id)setTimeout(()=>run(()=>sync(true)),0);
  });
  document.addEventListener('visibilitychange',()=>{if(user&&!document.hidden)run(()=>sync());});
  window.addEventListener('online',()=>{if(user)run(()=>sync());});
  setInterval(()=>{if(user&&!document.hidden&&!conflict)run(()=>sync());},12000);
})();