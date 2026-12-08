// Convo single-page frontend (mobile + desktop). No Discord logos/trademarks.
export const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Convo</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#11131a;color:#e8eaf2}
button{cursor:pointer;border:0;border-radius:8px;padding:9px 14px;background:#5b5bd6;color:#fff;font-weight:600}
button.ghost{background:#232635;color:#cfd3e6}button.small{padding:4px 9px;font-size:12px}
input,textarea,select{width:100%;padding:10px;border-radius:8px;border:1px solid #333850;background:#1a1d29;color:#e8eaf2;margin:5px 0}
a{color:#9db4ff}.card{background:#1a1d29;border:1px solid #2a2e42;border-radius:14px;padding:22px}
#auth{max-width:420px;margin:6vh auto;padding:16px}
#auth h1{font-size:40px;margin:0 0 4px}.sub{color:#9aa0b8;margin-bottom:18px}
.err{color:#ff8f8f;min-height:20px;font-size:14px}.ok{color:#8fe6a8;font-size:14px}
#app{display:none;height:100dvh}
#layout{display:flex;height:100%}
#rail{width:72px;background:#0c0e14;display:flex;flex-direction:column;align-items:center;padding:10px 0;gap:10px;overflow-y:auto}
.server{width:48px;height:48px;border-radius:50%;background:#232635;color:#fff;font-weight:700;font-size:18px;padding:0}
.server.active{background:#5b5bd6;border-radius:16px}
#side{width:240px;background:#161926;padding:14px;overflow-y:auto}
#side h3{margin:14px 0 6px;font-size:12px;text-transform:uppercase;color:#9aa0b8;letter-spacing:.06em}
.chan{display:block;width:100%;text-align:left;background:none;color:#cfd3e6;padding:7px 9px;border-radius:7px;font-weight:500}
.chan.active{background:#2a2e42;color:#fff}
#main{flex:1;display:flex;flex-direction:column;min-width:0}
#top{padding:13px 16px;border-bottom:1px solid #232635;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
#top b{font-size:17px}#msgs{flex:1;overflow-y:auto;padding:16px}
.msg{margin:0 0 14px}.msg .who{font-weight:700}.msg .when{color:#8a90a8;font-size:12px;margin-left:8px}
.msg .body{white-space:pre-wrap;word-break:break-word;margin-top:2px}
.msg .acts{margin-top:4px;display:flex;gap:6px}.pin{color:#ffd479;font-size:12px}
#composer{padding:12px 16px;border-top:1px solid #232635;display:flex;gap:8px}
#composer input{margin:0}
.log{border:1px solid #2a2e42;border-radius:10px;padding:12px;margin:0 0 10px;background:#171a26}
.log .meta{color:#8a90a8;font-size:12px}.tag{background:#232635;border-radius:20px;padding:2px 9px;font-size:12px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.grow{flex:1}
@media(max-width:700px){#side{width:150px}#rail{width:58px}}
</style></head><body>

<div id="auth">
  <h1>Convo</h1><div class="sub">Servers, channels, DMs, friends — and your data logs.</div>
  <div class="card">
    <div id="authErr" class="err"></div>
    <input id="name" placeholder="Display name (sign up only)" autocomplete="name">
    <input id="email" type="email" placeholder="Email" autocomplete="email">
    <input id="password" type="password" placeholder="Password (8+ characters)" autocomplete="current-password">
    <div class="row" style="margin-top:8px">
      <button id="loginBtn" class="grow">Sign in</button>
      <button id="signupBtn" class="ghost grow">Sign up</button>
    </div>
    <div style="text-align:center;color:#8a90a8;margin:14px 0">or</div>
    <button id="githubBtn" style="width:100%;background:#24292f">Continue with GitHub</button>
    <div id="ghBox" style="display:none;margin-top:12px">
      <p>Open <a id="ghLink" href="https://github.com/login/device" target="_blank" rel="noopener">github.com/login/device</a>
      and enter this code:</p>
      <p style="font-size:28px;font-weight:800;letter-spacing:.15em" id="ghCode"></p>
      <p class="sub" id="ghWait">Waiting for you to approve on GitHub…</p>
    </div>
  </div>
</div>

<div id="app"><div id="layout">
  <div id="rail"></div>
  <div id="side">
    <div id="meBox"></div>
    <h3>Views</h3>
    <button class="chan" data-view="chat"># Chat</button>
    <button class="chan" data-view="logs">▤ Data logs</button>
    <button class="chan" data-view="friends">☺ Friends &amp; DMs</button>
    <div id="chanBox"><h3>Channels</h3><div id="channels"></div>
      <input id="newChan" placeholder="new-channel">
      <button id="addChan" class="ghost small">+ Add channel</button>
      <h3>Invite</h3><div id="invite" class="sub"></div>
      <h3>Members</h3><div id="members" class="sub"></div>
    </div>
    <h3>Servers</h3>
    <input id="newServer" placeholder="New server name">
    <button id="addServer" class="ghost small">+ Create server</button>
    <input id="joinCode" placeholder="Invite code">
    <button id="joinServer" class="ghost small">Join server</button>
    <h3>Account</h3>
    <button id="logout" class="ghost small">Sign out</button>
  </div>
  <div id="main">
    <div id="top"><b id="title">Convo</b><span id="status" class="sub"></span></div>
    <div id="msgs"></div>
    <div id="composer"><input id="msgInput" placeholder="Message…"><button id="sendBtn">Send</button></div>
  </div>
</div></div>

<script>
var state=null, view='chat', serverId=null, channelId=null, dmUserId=null;
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function api(path,opts){opts=opts||{};opts.headers={'Content-Type':'application/json'};
  return fetch(path,opts).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Something went wrong');return d})})}
function post(path,data){return api(path,{method:'POST',body:JSON.stringify(data||{})})}
function authError(e){$('authErr').textContent=e.message}
function enter(){ $('auth').style.display='none'; $('app').style.display='block'; loadState(); }
$('loginBtn').onclick=function(){post('/api/auth/login',{email:$('email').value,password:$('password').value}).then(enter).catch(authError)};
$('signupBtn').onclick=function(){post('/api/auth/signup',{name:$('name').value,email:$('email').value,password:$('password').value}).then(enter).catch(authError)};
$('logout').onclick=function(){post('/api/auth/logout').then(function(){location.reload()})};
$('githubBtn').onclick=function(){
  post('/api/auth/github/start').then(function(d){
    $('ghBox').style.display='block'; $('ghCode').textContent=d.userCode; $('ghLink').href=d.verificationUri;
    var wait=(d.interval||5)*1000;
    (function poll(){ setTimeout(function(){
      post('/api/auth/github/poll',{pendingId:d.pendingId}).then(function(r){
        if(r.pending){ if(r.slowDown)wait+=5000; poll(); } else enter();
      }).catch(authError);
    },wait); })();
  }).catch(authError);
};
function loadState(){ api('/api/state').then(function(d){ state=d; render(); }).catch(function(){ $('auth').style.display='block'; }); }
function curServer(){ return (state.servers||[]).filter(function(s){return s.id===serverId})[0] }
function render(){
  $('meBox').innerHTML='<b>'+esc(state.user.displayName)+'</b><div class="sub">'+esc(state.user.email||state.user.githubLogin||'')+'</div>';
  if(!serverId && state.servers.length) serverId=state.servers[0].id;
  $('rail').innerHTML=state.servers.map(function(s){
    return '<button class="server'+(s.id===serverId?' active':'')+'" title="'+esc(s.name)+'" onclick="pickServer('+s.id+')">'+esc(s.name.slice(0,1).toUpperCase())+'</button>';
  }).join('');
  var s=curServer();
  $('channels').innerHTML=s?s.channels.map(function(c){
    return '<button class="chan'+(c.id===channelId?' active':'')+'" onclick="pickChannel('+c.id+')">'+(c.kind==='voice'?'🔊 ':'# ')+esc(c.name)+'</button>';
  }).join(''):'<div class="sub">Create or join a server.</div>';
  $('invite').textContent=s?('Invite code: '+s.invite_code+' · your role: '+s.role):'';
  document.querySelectorAll('[data-view]').forEach(function(b){b.classList.toggle('active',b.dataset.view===view)});
  $('chanBox').style.display=view==='chat'?'block':'none';
  $('composer').style.display=(view==='chat'||dmUserId)?'flex':'none';
  if(view==='chat'){ if(s&&!channelId&&s.channels.length)channelId=s.channels[0].id; loadMessages(); loadMembers(); }
  if(view==='logs') loadLogs();
  if(view==='friends') loadFriends();
}
function pickServer(id){serverId=id;channelId=null;view='chat';render()}
function pickChannel(id){channelId=id;render()}
document.querySelectorAll('[data-view]').forEach(function(b){b.onclick=function(){view=b.dataset.view;if(view!=='friends')dmUserId=null;render()}});
function loadMembers(){ if(!serverId)return; api('/api/servers/'+serverId+'/members').then(function(d){
  $('members').innerHTML=d.members.map(function(m){return esc(m.display_name)+' ('+esc(m.role)+')'}).join('<br>');
}).catch(function(){}); }
function msgHtml(m){
  var reacts=(m.reactions||[]).map(function(r){return '<span class="tag">'+esc(r.emoji)+' '+r.n+'</span>'}).join(' ');
  return '<div class="msg"><span class="who">'+esc(m.display_name)+'</span><span class="when">'+esc(m.created_at)+' UTC</span>'
    +(m.pinned?' <span class="pin">📌 pinned</span>':'')
    +'<div class="body">'+esc(m.body)+'</div><div class="acts">'+reacts
    +' <button class="ghost small" onclick="react('+m.id+')">👍</button>'
    +' <button class="ghost small" onclick="pin('+m.id+')">'+(m.pinned?'Unpin':'Pin')+'</button></div></div>';
}
function loadMessages(){
  var s=curServer(); if(!s||!channelId){$('title').textContent='Convo';$('msgs').innerHTML='<p class="sub">Create a server on the left to start chatting.</p>';return}
  api('/api/channels/'+channelId+'/messages').then(function(d){
    $('title').textContent='# '+d.channel.name+' · '+s.name;
    $('msgs').innerHTML=d.messages.length?d.messages.map(msgHtml).join(''):'<p class="sub">No messages yet. Say hi.</p>';
    $('msgs').scrollTop=$('msgs').scrollHeight;
  }).catch(function(e){$('status').textContent=e.message});
}
function react(id){post('/api/messages/'+id+'/react',{emoji:'👍'}).then(loadMessages)}
function pin(id){post('/api/messages/'+id+'/pin').then(loadMessages)}
function send(){
  var text=$('msgInput').value.trim(); if(!text)return;
  var p=dmUserId?post('/api/dms/'+dmUserId,{body:text}):post('/api/channels/'+channelId+'/messages',{body:text});
  p.then(function(){$('msgInput').value=''; if(dmUserId)loadDms(); else loadMessages();}).catch(function(e){$('status').textContent=e.message});
}
$('sendBtn').onclick=send;
$('msgInput').addEventListener('keydown',function(e){if(e.key==='Enter')send()});
$('addServer').onclick=function(){post('/api/servers',{name:$('newServer').value}).then(function(d){serverId=d.id;channelId=null;$('newServer').value='';loadState()}).catch(function(e){$('status').textContent=e.message})};
$('joinServer').onclick=function(){post('/api/servers/join',{code:$('joinCode').value}).then(function(d){serverId=d.id;channelId=null;loadState()}).catch(function(e){$('status').textContent=e.message})};
$('addChan').onclick=function(){post('/api/channels',{serverId:serverId,name:$('newChan').value}).then(function(d){channelId=d.id;$('newChan').value='';loadState()}).catch(function(e){$('status').textContent=e.message})};
function loadLogs(){
  $('title').textContent='Data logs'; $('composer').style.display='none';
  $('msgs').innerHTML='<div class="card" style="margin-bottom:14px"><b>Add a log</b>'
    +'<input id="logTitle" placeholder="Title"><textarea id="logBody" rows="3" placeholder="Details"></textarea>'
    +'<div class="row"><input id="logTags" placeholder="tags, comma separated" class="grow"><button onclick="addLog()">Save log</button></div>'
    +'<div class="sub">Logs from your Discord WhatsApp agent land here once that agent is connected.</div></div>'
    +'<div class="row"><input id="logQ" placeholder="Search logs…" class="grow"><button class="ghost" onclick="searchLogs()">Search</button></div>'
    +'<div id="logList" style="margin-top:12px"></div>';
  searchLogs();
}
function searchLogs(){
  var q=$('logQ')?$('logQ').value:'';
  api('/api/logs?q='+encodeURIComponent(q)).then(function(d){
    $('logList').innerHTML=d.logs.length?d.logs.map(function(l){
      return '<div class="log"><b>'+esc(l.title)+'</b> <span class="tag">'+esc(l.source)+'</span>'
        +'<div class="meta">'+esc(l.created_at)+' UTC'+(l.tags?' · '+esc(l.tags):'')+'</div>'
        +'<div style="white-space:pre-wrap;margin:6px 0">'+esc(l.body)+'</div>'
        +'<button class="ghost small" onclick="delLog('+l.id+')">Delete</button></div>';
    }).join(''):'<p class="sub">No logs yet.</p>';
  });
}
function addLog(){post('/api/logs',{title:$('logTitle').value,body:$('logBody').value,tags:$('logTags').value,source:'manual'}).then(loadLogs).catch(function(e){$('status').textContent=e.message})}
function delLog(id){api('/api/logs/'+id,{method:'DELETE'}).then(searchLogs)}
function loadFriends(){
  $('title').textContent='Friends & DMs'; $('composer').style.display=dmUserId?'flex':'none';
  var list=(state.friends||[]).map(function(f){
    var btn=f.status==='accepted'?'<button class="ghost small" onclick="openDm('+f.id+',\\''+esc(f.display_name)+'\\')">Message</button>'
      :(f.direction==='incoming'?'<button class="ghost small" onclick="addFriend('+f.id+')">Accept</button>':'<span class="sub">pending</span>');
    return '<div class="log row"><span class="grow"><b>'+esc(f.display_name)+'</b> <span class="sub">'+esc(f.email||'')+'</span></span>'+btn+'</div>';
  }).join('');
  $('msgs').innerHTML='<div class="row"><input id="userQ" placeholder="Search people by name or email…" class="grow">'
    +'<button class="ghost" onclick="searchUsers()">Search</button></div><div id="userResults" style="margin:10px 0"></div>'
    +'<h3>Your friends</h3>'+(list||'<p class="sub">No friends yet. Search above and add someone.</p>')
    +'<div id="dmBox"></div>';
  if(dmUserId)loadDms();
}
function searchUsers(){
  api('/api/users/search?q='+encodeURIComponent($('userQ').value)).then(function(d){
    $('userResults').innerHTML=d.users.length?d.users.map(function(u){
      return '<div class="log row"><span class="grow"><b>'+esc(u.display_name)+'</b> <span class="sub">'+esc(u.email||u.github_login||'')+'</span></span>'
        +'<button class="ghost small" onclick="addFriend('+u.id+')">Add friend</button>'
        +'<button class="ghost small" onclick="openDm('+u.id+',\\''+esc(u.display_name)+'\\')">DM</button></div>';
    }).join(''):'<p class="sub">Nobody found.</p>';
  });
}
function addFriend(id){post('/api/friends',{userId:id}).then(loadState)}
function openDm(id,name){dmUserId=id;$('title').textContent='DM · '+name;$('composer').style.display='flex';loadDms()}
function loadDms(){
  api('/api/dms/'+dmUserId).then(function(d){
    var box=$('dmBox')||$('msgs');
    box.innerHTML='<h3>Direct messages</h3>'+(d.dms.length?d.dms.map(function(m){
      return '<div class="msg"><span class="who">'+esc(m.display_name)+'</span><span class="when">'+esc(m.created_at)+' UTC</span><div class="body">'+esc(m.body)+'</div></div>';
    }).join(''):'<p class="sub">No DMs yet.</p>');
  });
}
api('/api/me').then(enter).catch(function(){});
</script></body></html>`;
