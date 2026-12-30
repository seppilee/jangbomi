const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(require.resolve('../sync.js'),'utf8');
const DATA='jangbomi-v2';
const fixture=()=>({weekday:6,setup:true,demo:false,items:[{name:'Synthetic test item',id:1,cycle:7,history:[],checked:false}],logs:[],categoryOverrides:{},customCategories:[]});

function makeApp(connected=true){
  const data=new Map([[DATA,JSON.stringify(fixture())]]);
  const nodes=new Map();
  const listeners={};
  const applied=[];
  let writes=0,fetches=0,authChange;
  const doc={hidden:false,activeElement:{matches:()=>true},getElementById(id){
    if(!nodes.has(id))nodes.set(id,{hidden:false,textContent:'',open:false,showModal(){this.open=true}});
    return nodes.get(id);
  },addEventListener(){}};
  const browser={
    replaceState:value=>applied.push(value),
    addEventListener:(key,callback)=>listeners[key]=callback,
    // Synthetic auth; no actual service connection or credentials used.
    supabase:connected?{createClient:()=>({auth:{onAuthStateChange(callback){authChange=callback}},from(){fetches++;throw Error('unexpected network')}})}:undefined,
  };
  const storage={
    getItem:key=>data.get(key)??null,
    setItem:(key,value)=>{writes++;data.set(key,value)},
    removeItem:key=>data.delete(key),
  };
  vm.runInNewContext(source,{window:browser,document:doc,localStorage:storage,setTimeout:()=>0,clearTimeout(){},setInterval(){},console});
  return {data,doc,applied,notify:e=>listeners.storage(e),authChange,syncNow:()=>browser.syncNow(),writes:()=>writes,fetches:()=>fetches};
}

test('a different tab removing the shopping state clears the displayed list, even with input focused',()=>{
  const app=makeApp();
  app.data.delete(DATA);
  app.notify({key:DATA,newValue:null});
  assert.equal(app.applied.length,1);
  assert.equal(app.applied[0].setup,false);
  assert.equal(app.applied[0].items.length,0);
  assert.equal(app.writes(),0);
  assert.equal(app.fetches(),0);
});
test('storage.clear also resets stale displayed shopping state',()=>{
  const app=makeApp();
  app.data.clear();
  app.notify({key:null,newValue:null});
  assert.equal(app.applied.length,1);
  assert.equal(app.applied[0].items.length,0);
});
test('a delayed removal event does not replace freshly restored state',()=>{
  const app=makeApp();
  app.notify({key:DATA,newValue:null});
  assert.equal(app.applied.length,0);
});
test('ordinary updates still respect the active editing field and reload when idle',()=>{
  const app=makeApp();
  const updated={...fixture(),weekday:2};
  app.data.set(DATA,JSON.stringify(updated));
  app.notify({key:DATA,newValue:JSON.stringify(updated)});
  assert.equal(app.applied.length,0);
  app.doc.activeElement={matches:()=>false};
  app.notify({key:DATA,newValue:JSON.stringify(updated)});
  assert.equal(app.applied.length,1);
  assert.equal(app.applied[0].weekday,2);
});

test('a cleared signed-in device no longer shows account state or syncs from a stale session',async()=>{
  const app=makeApp();
  app.authChange('SIGNED_IN',{user:{id:'fixture-owner',email:'fixture@example.invalid'}});
  assert.equal(app.doc.getElementById('accountButton').textContent,'내 계정');
  app.data.delete(DATA);
  app.notify({key:DATA,newValue:null});
  assert.equal(app.doc.getElementById('accountButton').textContent,'로그인');
  assert.equal(app.doc.getElementById('accountEmail').textContent,'');
  await app.syncNow();
  assert.equal(app.fetches(),0);
  assert.equal(app.writes(),0);
});

test('cross-tab clearing also works when the remote SDK is not available',()=>{
  const app=makeApp(false);
  app.data.delete(DATA);
  app.notify({key:DATA,newValue:null});
  assert.equal(app.applied.length,1);
  assert.equal(app.applied[0].items.length,0);
});
