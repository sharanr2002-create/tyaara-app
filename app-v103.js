/* TYAARA cloud PWA. Browser uses only the Supabase publishable key; RLS is the security boundary. */
const SUPABASE_URL='https://ycvrsdqaaejsbhomtxzx.supabase.co';
const SUPABASE_PUBLISHABLE_KEY='sb_publishable_tuG4FRzmIvg1X4eSuKhlnA_hPaFC4G6';
const {createClient}=supabase;
// Avoid stale Web Locks on suspended Safari/iPadOS tabs blocking auth.getSession().
let tyaaraAuthQueue=Promise.resolve();
const tyaaraAuthLock=async(_name,_acquireTimeout,fn)=>{
 const operation=tyaaraAuthQueue.then(fn,fn);
 tyaaraAuthQueue=operation.then(()=>undefined,()=>undefined);
 return await operation;
};
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{
 autoRefreshToken:true,persistSession:true,detectSessionInUrl:false,flowType:'pkce',lock:tyaaraAuthLock
}});
const $=s=>document.querySelector(s); const money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const formatFundDate=value=>{if(!value)return '—';const raw=String(value);const dateOnly=/^\d{4}-\d{2}-\d{2}$/.test(raw);const d=new Date(dateOnly?raw+'T00:00:00+05:30':raw);if(Number.isNaN(d.getTime()))return esc(raw);return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric'}).format(d)};
const formatFundDateTime=value=>{if(!value)return '—';const d=new Date(value);if(Number.isNaN(d.getTime()))return esc(String(value));return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}).format(d)+' IST'};
let sessionEpoch=0;
let dataLoadIssues=[];
let user=null, membership=null, orgId=null, page='Dashboard', rows={events:[],vendors:[],workers:[],transactions:[],memberships:[],workerFunds:[],fundAssignments:[],transactionArchive:[],fundAssignmentArchive:[]};
const pageHistory=[];
let pendingWhatsAppPdfFile=null;
let notificationRefreshTimer=null;
const sections=['Dashboard','P&L Accounts','Transactions','Fund Assignments','Approvals','Events','Vendors','Workers','User Accounts','Reports','WhatsApp Reports'];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isAdmin=()=>membership?.role==='admin'; const perm=s=>isAdmin()?'full':(membership?.permissions?.[s]||'none'); const can=(s,l='view')=>{let p=perm(s);return p==='full'||(l==='view'&&['view','add','edit'].includes(p))||(l==='add'&&['add','edit'].includes(p))||(l==='edit'&&p==='edit')};
function msg(t,kind='error'){return `<div class="${kind}">${esc(t)}</div>`}
function loginView(error=''){ $('#app').innerHTML=`<div class="login-wrap"><form class="login" id="loginForm"><div class="brand brand-logo"><img src="icon.svg" alt="" width="38" height="38"><span>TYAARA</span></div><div class="sub">Event management workspace</div>${error?msg(error):''}<div class="field"><label>User ID</label><input name="username" type="text" required autocomplete="username" autocapitalize="characters" placeholder="e.g. OWNER001"></div><div class="field"><label>Password</label><input name="password" type="password" required autocomplete="current-password"></div><button class="btn" style="width:100%">Sign in</button><p class="footnote">Sign in with the User ID provided by your TYAARA administrator.</p></form></div>`;$('#loginForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const b=e.target.querySelector('button');b.disabled=true;b.textContent='Signing in…';let response,body;try{response=await fetch(SUPABASE_URL+'/functions/v1/username-login',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','apikey':SUPABASE_PUBLISHABLE_KEY},body:JSON.stringify({username:String(f.get('username')).trim().toUpperCase(),password:f.get('password')})});body=await response.json()}catch(fetchError){loginView('Could not reach the TYAARA login server. Check your connection and try again.');return}if(!response.ok){const detail=[body?.error||body?.message,body?.diagnostic?.message,body?.diagnostic?.details,body?.diagnostic?.hint].filter(Boolean).join(' — ');loginView(detail||('Login server returned HTTP '+response.status+'.'));return}if(!body?.access_token||!body?.refresh_token){loginView(body?.error||'User ID sign-in did not return a session.');return}const data=body;const {error:sessionError}=await db.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});if(sessionError){loginView('Sign-in failed. Please try again.');return}await boot()}}
function withTimeout(promise,label,ms=45000){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+' timed out. Your saved cloud records have not been deleted. Check your connection and retry, or sign in again.')),ms)})]).finally(()=>clearTimeout(timer))}
function clearSessionWorkspace(){
 sessionEpoch++;
 user=null;membership=null;orgId=null;page='Dashboard';pageHistory.length=0;dataLoadIssues=[];
 rows={events:[],vendors:[],workers:[],transactions:[],memberships:[],workerFunds:[]};
 pendingWhatsAppPdfFile=null;
 if(notificationRefreshTimer){clearInterval(notificationRefreshTimer);notificationRefreshTimer=null}
}
async function boot(){
 const epoch=++sessionEpoch;
 user=null;membership=null;orgId=null;page='Dashboard';pageHistory.length=0;
 rows={events:[],vendors:[],workers:[],transactions:[],memberships:[],workerFunds:[]};pendingWhatsAppPdfFile=null;
 try{
  const sessionResult=await withTimeout(db.auth.getSession(),'Session check',90000);
  if(epoch!==sessionEpoch)return;
  user=sessionResult.data?.session?.user||null;
  if(!user){clearSessionWorkspace();loginView();return}
  const authenticatedUserId=user.id;
  const result=await withTimeout(db.from('org_memberships').select('id,org_id,user_id,username,display_name,role,active,permissions').eq('user_id',authenticatedUserId).eq('active',true).limit(1).maybeSingle(),'Workspace access check',60000);
  if(epoch!==sessionEpoch)return;
  if(result.error||!result.data){clearSessionWorkspace();await db.auth.signOut({scope:'local'});loginView(result.error?.message||'No active TYAARA membership was found. Ask the administrator to add your membership.');return}
  membership=result.data;orgId=result.data.org_id;
  const activeOrgId=orgId;
  await withTimeout(loadAll(epoch,activeOrgId),'Workspace data loading',120000);
  if(epoch!==sessionEpoch)return;
  page='Dashboard';pageHistory.length=0;
  render();startNotificationRefresh();
 }catch(error){
  if(epoch!==sessionEpoch)return;
  console.error('TYAARA startup failed:',error);
  clearSessionWorkspace();
  const root=$('#app');
  if(root)root.innerHTML='<div class="login-wrap"><div class="login"><div class="brand brand-logo"><img src="icon.svg" alt="" width="38" height="38"><span>TYAARA</span></div><h2>Workspace could not load</h2><p>'+esc(error?.message||'An unexpected startup error occurred.')+'</p><button class="btn" id="retryBoot" style="width:100%">Try again</button><button class="btn soft" id="returnLogin" type="button" style="width:100%;margin-top:10px">Return to sign in</button><p class="footnote">Your saved cloud business records, accounts and transactions are untouched. This only restarts the browser session check.</p></div></div>';
  $('#retryBoot')?.addEventListener('click',()=>boot());$('#returnLogin')?.addEventListener('click',()=>{clearSessionWorkspace();loginView();});
 }
}
async function loadAll(epoch=sessionEpoch,activeOrgId=orgId){
 const names=['events','vendors','workers','transactions'];
 for(const n of names){
  const {data,error}=await db.from(n).select('*').eq('org_id',activeOrgId).order(n==='transactions'?'transaction_date':n==='events'?'event_date':'created_at',{ascending:false});
  if(epoch!==sessionEpoch)return;
  if(error){console.warn(n,error.message);dataLoadIssues.push({table:n,message:error.message,code:error.code||''});rows[n]=[]}else rows[n]=data||[];
 }
 const {data:members,error:membersError}=await db.from('org_memberships').select('user_id,display_name,username').eq('org_id',activeOrgId);
 if(epoch!==sessionEpoch)return;
 if(membersError){console.warn('Could not load transaction creator names:',membersError.message);dataLoadIssues.push({table:'org_memberships (names)',message:membersError.message,code:membersError.code||''});rows.memberships=[]}else rows.memberships=members||[];
 if(isAdmin()){const funds=await db.from('worker_fund_allocations').select('id,org_id,worker_id,allocated_amount,assignment_date').eq('org_id',activeOrgId);if(epoch!==sessionEpoch)return;if(funds.error){console.warn('Could not load worker funds:',funds.error.message);dataLoadIssues.push({table:'worker_fund_allocations',message:funds.error.message,code:funds.error.code||''});rows.workerFunds=[]}else rows.workerFunds=funds.data||[]}else rows.workerFunds=[];if(isAdmin()){const assignments=await db.from('fund_assignments').select('id,org_id,assignee_type,worker_id,vendor_id,assignment_date,amount,event_id,created_by,created_at').eq('org_id',activeOrgId).order('assignment_date',{ascending:false}).order('created_at',{ascending:false});if(epoch!==sessionEpoch)return;if(assignments.error){console.warn('Could not load fund assignments:',assignments.error.message);dataLoadIssues.push({table:'fund_assignments',message:assignments.error.message,code:assignments.error.code||''});rows.fundAssignments=[]}else rows.fundAssignments=assignments.data||[]}else rows.fundAssignments=[];if(isAdmin()){const archived=await db.from('transaction_deletion_history').select('id,org_id,original_transaction_id,transaction_snapshot,removed_by,removed_at').eq('org_id',activeOrgId).order('removed_at',{ascending:false});if(epoch!==sessionEpoch)return;if(archived.error){console.warn('Could not load transaction deletion history:',archived.error.message);rows.transactionArchive=[]}else rows.transactionArchive=archived.data||[]}else rows.transactionArchive=[];if(isAdmin()){const fa=await db.from('fund_assignment_deletion_history').select('*').eq('org_id',activeOrgId).order('removed_at',{ascending:false});if(epoch!==sessionEpoch)return;rows.fundAssignmentArchive=fa.error?[]:(fa.data||[])}else rows.fundAssignmentArchive=[];
}
let tyaaraInstallPrompt=null;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();tyaaraInstallPrompt=event});
function pinTyaaraToHome(){
 if(window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone){alert('TYAARA is already installed on your Home Screen.');return}
 if(tyaaraInstallPrompt){tyaaraInstallPrompt.prompt();tyaaraInstallPrompt.userChoice.then(()=>{tyaaraInstallPrompt=null}).catch(()=>{});return}
 const ua=navigator.userAgent||'';
 if(/iPhone|iPad|iPod/.test(ua)){alert('To pin TYAARA on your iPhone:\n\n1. Open this page in Safari.\n2. Tap the Share button (square with an upward arrow).\n3. Scroll down and tap Add to Home Screen.\n4. Keep the name TYAARA and tap Add.\n\nThe TYAARA icon will appear on your Home Screen.');}
 else if(/Android/.test(ua)){alert('To install TYAARA on Android:\n\n1. Open the browser menu (three dots).\n2. Tap Install app or Add to Home screen.\n3. Confirm Install.');}
 else{alert('To install TYAARA on your computer, open your browser menu and choose Install TYAARA or Install app, if available. You can also bookmark this page.');}
}
function shell(){return `<div class="app-shell"><aside class="sidebar" id="sidebar"><div class="brand brand-logo"><img src="icon.svg" alt="" width="38" height="38"><span>TYAARA</span></div><div class="nav">${sections.filter(s=>s==='Dashboard'||(s==='Approvals'&&isAdmin())||(s==='User Accounts'&&isAdmin())||(s==='Transactions'&&can('transactions'))||(s==='P&L Accounts'&&can('transactions'))||(s==='Fund Assignments'&&isAdmin())||(s==='Reports'&&can('transactions'))||(s==='WhatsApp Reports'&&isAdmin())||(s==='Events'&&can('events'))||(s==='Vendors'&&can('vendors'))||(s==='Workers'&&can('workers'))).map(s=>`<button data-page="${s}" class="${page===s?'active':''}">${({Dashboard:'◫','P&L Accounts':'▤',Transactions:'↔','Fund Assignments':'₹',Approvals:'✓',Events:'◇',Vendors:'▣',Workers:'♙','User Accounts':'♧',Reports:'▤','WhatsApp Reports':'◉'})[s]} &nbsp; ${s}</button>`).join('')}</div><div class="side-foot">Signed in as ${esc(membership.display_name)}<br>${esc(membership.role)}</div></aside><button type="button" class="sidebar-backdrop" id="sidebarBackdrop" aria-label="Close navigation menu" tabindex="-1"></button><main class="main"><header class="topbar"><div><button class="btn soft mobile-menu" id="menuBtn" aria-label="Open navigation menu">☰</button> ${page!=='Dashboard'?"<button type=\"button\" id=\"backBtn\" aria-label=\"Go back\" style=\"display:inline-flex!important;align-items:center;gap:5px;padding:9px 12px;margin-left:5px;border:1px solid #d5dce5;border-radius:10px;background:#eef1f5;color:#17263c;font-size:14px;font-weight:700;white-space:nowrap\">← Back</button>":''} <strong>${esc(page==='Employees'?'User Accounts':page)}</strong></div><div class="actions"><button type="button" class="top-refresh-btn" id="refreshApp" aria-label="Refresh TYAARA and load latest updates" title="Refresh TYAARA and load latest updates"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/></svg></button><span class="muted">${esc(membership.display_name)}</span>${notificationButton()}<button class="btn soft" id="pinApp">⌂ Install app</button><button class="btn soft" id="signOut">Sign out</button></div></header><section class="content" id="view"></section></main></div>`}
function navigateTo(next){if(!next||next===page)return;if(next==='Dashboard')pageHistory.length=0;else pageHistory.push(page);page=next;render()}
function goBack(){const previous=pageHistory.pop();page=previous||'Dashboard';render()}
async function finishLocalSignOut(){
 // Clear the UI and in-memory records before showing the next sign-in screen.
 clearSessionWorkspace();
 try{
  const {data,error}=await db.auth.getSession();
  if(error)throw error;
  // A missing session means the browser is already signed out. Do not turn
  // that normal state into a sign-out error for the next person.
  if(data?.session){
   const result=await db.auth.signOut({scope:'local'});
   if(result.error&&!/auth session missing/i.test(result.error.message||''))throw result.error;
  }
 }catch(error){
  // Never leave the previous user's workspace visible. The local sign-in
  // screen is safe to show even when Supabase has no session to revoke.
  console.warn('TYAARA local sign-out cleanup:',error?.message||error);
 }
 clearSessionWorkspace();
 loginView();
}
function closeSidebar(){const side=$('#sidebar');side?.classList.remove('open');$('#sidebarBackdrop')?.classList.remove('visible');$('#menuBtn')?.setAttribute('aria-expanded','false')}
if(!document.documentElement.dataset.tyaaraOutsideClose){document.documentElement.dataset.tyaaraOutsideClose='1';document.addEventListener('click',event=>{const side=$('#sidebar');if(!side?.classList.contains('open'))return;const target=event.target;if(side.contains(target)||$('#menuBtn')?.contains(target))return;closeSidebar()},true)}
function render(){ $('#app').innerHTML=shell(); const topbar=$('.topbar'),mainForHeader=$('.main'); const syncTyaaraHeaderHeight=()=>{if(topbar&&mainForHeader)mainForHeader.style.setProperty('--tyaara-header-height',Math.ceil(topbar.getBoundingClientRect().height)+'px')}; syncTyaaraHeaderHeight(); if(window.__tyaaraHeaderObserver)window.__tyaaraHeaderObserver.disconnect(); if(topbar&&'ResizeObserver'in window){window.__tyaaraHeaderObserver=new ResizeObserver(syncTyaaraHeaderHeight);window.__tyaaraHeaderObserver.observe(topbar)} window.addEventListener('resize',syncTyaaraHeaderHeight,{passive:true}); const layoutMain=$('.main'),layoutContent=$('.content'),layoutView=$('#view'); if(layoutMain){layoutMain.style.setProperty('display','block','important');layoutMain.style.setProperty('height','auto','important');layoutMain.style.setProperty('min-height','0','important');layoutMain.style.setProperty('margin-top','0','important');layoutMain.style.setProperty('padding-top','0','important');layoutMain.style.setProperty('justify-content','flex-start','important');} if(layoutContent){layoutContent.style.setProperty('display','block','important');layoutContent.style.setProperty('height','auto','important');layoutContent.style.setProperty('min-height','0','important');layoutContent.style.setProperty('margin-top','0','important');layoutContent.style.setProperty('padding-top','12px','important');} if(layoutView){layoutView.style.setProperty('display','block','important');layoutView.style.setProperty('height','auto','important');layoutView.style.setProperty('min-height','0','important');layoutView.style.setProperty('margin-top','0','important');layoutView.style.setProperty('padding-top','0','important');} const main=$('.main'); if(main)main.style.removeProperty('padding-top'); window.scrollTo(0,0); document.documentElement.scrollTop=0; document.body.scrollTop=0; requestAnimationFrame(()=>{window.scrollTo(0,0);document.documentElement.scrollTop=0;document.body.scrollTop=0}); setTimeout(()=>{if(window.scrollY>0)window.scrollTo(0,0)},80);document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>navigateTo(b.dataset.page));$('#backBtn')?.addEventListener('click',goBack);$('#menuBtn')?.addEventListener('click',()=>{const side=$('#sidebar');const opening=!side?.classList.contains('open');side?.classList.toggle('open',opening);$('#sidebarBackdrop')?.classList.toggle('visible',opening);$('#menuBtn')?.setAttribute('aria-expanded',String(opening))});$('#sidebarBackdrop')?.addEventListener('click',closeSidebar);document.addEventListener('keydown',event=>{if(event.key==='Escape')closeSidebar()});$('#signOut').onclick=async()=>{const button=$('#signOut');if(button){button.disabled=true;button.textContent='Signing out…'}clearSessionWorkspace();$('#app').innerHTML='<div class="login-wrap"><div class="login"><div class="brand brand-logo"><img src="icon.svg" alt="" width="38" height="38"><span>TYAARA</span></div><p>Signing out and clearing this workspace…</p></div></div>';await finishLocalSignOut()};$('#refreshApp')?.addEventListener('click',async()=>{const button=$('#refreshApp');if(!button||button.disabled)return;button.disabled=true;button.classList.add('is-refreshing');button.title='Checking for TYAARA updates…';button.setAttribute('aria-label','Checking for TYAARA updates');try{if('serviceWorker' in navigator){const registration=await navigator.serviceWorker.getRegistration();if(registration)await registration.update();}}catch(error){console.warn('TYAARA update check:',error?.message||error)}location.reload()});$('#pinApp')?.addEventListener('click',pinTyaaraToHome);$('#approvalNotifications')?.addEventListener('click',async()=>{await refreshNotificationRows();navigateTo('Approvals')});renderPage()}
function notificationButton(){
 if(!isAdmin())return '';
 const count=rows.transactions.filter(t=>t.status==='pending').length;
 return '<button type="button" class="notification-btn '+(count?'has-pending':'all-clear')+'" id="approvalNotifications" aria-label="'+(count?count+' pending approvals':'All approvals complete')+'" title="'+(count?count+' pending approvals':'All approvals complete')+'"><svg class="notification-bell" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><span>Notifications</span><span class="notification-count" id="approvalNotificationCount">'+(count>99?'99+':count)+'</span></button>';
}
async function refreshNotificationRows(){
 if(!user||!orgId||!isAdmin())return;
 const epoch=sessionEpoch,activeOrgId=orgId;
 const {data,error}=await db.from('transactions').select('*').eq('org_id',activeOrgId).order('transaction_date',{ascending:false});
 if(error||epoch!==sessionEpoch)return;
 rows.transactions=data||[];
 const count=rows.transactions.filter(t=>t.status==='pending').length;
 const badge=$('#approvalNotificationCount');
 if(badge){badge.textContent=count>99?'99+':String(count);const button=badge.closest('#approvalNotifications');if(button){button.classList.toggle('has-pending',count>0);button.classList.toggle('all-clear',count===0);button.setAttribute('aria-label',count?count+' pending approvals':'All approvals complete');button.title=count?count+' pending approvals':'All approvals complete'}}
 if(page==='Dashboard'||page==='Approvals')renderPage();
}
function startNotificationRefresh(){
 if(notificationRefreshTimer)clearInterval(notificationRefreshTimer);
 notificationRefreshTimer=setInterval(()=>{if(document.visibilityState==='visible')refreshNotificationRows()},20000);
}
function dashCard(kind,icon,label,value){return '<article class="dash-card '+kind+'"><span class="dash-icon">'+icon+'</span><span class="dash-label">'+label+'</span><strong>'+value+'</strong></article>'}
function stat(label,value){return `<div class="stat"><small>${label}</small><b>${value}</b></div>`}
function table(headers,body){return `<div class="panel"><table><thead><tr>${headers.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${body||`<tr><td colspan="${headers.length}" class="empty">No records yet</td></tr>`}</tbody></table></div>`}
function renderPage(){const v=$('#view');v.className=page==='Dashboard'?'dashboard-view':'';if(page==='Dashboard'){
const approved=rows.transactions.filter(t=>t.status==='approved');
const income=approved.filter(t=>t.transaction_type==='Income').reduce((a,t)=>a+Number(t.amount),0);
const expense=approved.filter(t=>t.transaction_type==='Expense').reduce((a,t)=>a+Number(t.amount),0);
const pending=rows.transactions.filter(t=>t.status==='pending').length;
const today=new Date().toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',year:'numeric'});
const recent=rows.transactions.slice(0,8).map(t=>'<tr><td>'+esc(t.transaction_date)+'</td><td>'+esc(t.transaction_type)+'</td><td>'+esc(t.payee)+'</td><td>'+money(t.amount)+'</td><td><span class="tag '+t.status+'">'+t.status+'</span></td></tr>').join('');
v.innerHTML=(dataLoadIssues.length?'<section class="data-load-warning" role="alert"><strong>Some TYAARA records could not be loaded</strong><p>'+dataLoadIssues.map(x=>esc(x.table+(x.code?' ['+x.code+']':'')+': '+x.message)).join('<br>')+'</p><button type="button" class="btn" id="retryDataLoad">Retry loading records</button></section>':'')+'<section class="dash-hero"><div><div class="dash-eyebrow">TYAARA BUSINESS WORKSPACE</div><h1>Tyaara A/C</h1><p>Dashboard · Your business at a glance</p></div><div class="dash-date">'+today+'</div></section>'+
'<section class="dash-section"><div class="dash-section-title"><h2>Financial overview</h2><span>Approved transactions</span></div><div class="dash-cards">'+
dashCard('income','↗','Approved income',money(income))+dashCard('expense','↘','Approved expenses',money(expense))+dashCard('balance','₹','Net balance',money(income-expense))+dashCard('pending','◷','Pending approvals',pending)+
'</div></section><section class="dash-section"><div class="dash-section-title"><h2>Operations</h2><span>Current records</span></div><div class="dash-cards">'+
dashCard('','◇','Events',rows.events.length)+dashCard('','▣','Vendors',rows.vendors.length)+dashCard('','♙','Workers',rows.workers.length)+dashCard('','↔','Transactions',rows.transactions.length)+(can('transactions')?'<button type="button" class="dash-card pnl-dashboard-card" id="openPLDashboard"><span class="dash-icon">▤</span><span class="dash-label">P&amp;L Accounts</span><strong>View statement</strong><span class="pnl-card-caption">Income · Expenses · Net profit / loss</span></button>':'')+(isAdmin()?dashCard('balance','₹','Total funds assigned',money(rows.fundAssignments.reduce((sum,f)=>sum+Number(f.amount||0),0)))+dashCard('expense','↘','Approved fund expenses',money(rows.transactions.filter(t=>t.status==='approved'&&String(t.transaction_type).toLowerCase()==='expense'&&(t.worker_id||t.vendor_id)).reduce((sum,t)=>sum+Number(t.amount||0),0)))+dashCard('income','✓','Remaining fund balance',money(rows.fundAssignments.reduce((sum,f)=>sum+Number(f.amount||0),0)-rows.transactions.filter(t=>t.status==='approved'&&String(t.transaction_type).toLowerCase()==='expense'&&(t.worker_id||t.vendor_id)).reduce((sum,t)=>sum+Number(t.amount||0),0)))+dashCard('','♙','Worker assigned',money(rows.fundAssignments.filter(f=>f.assignee_type==='worker').reduce((sum,f)=>sum+Number(f.amount||0),0)))+dashCard('','▣','Vendor assigned',money(rows.fundAssignments.filter(f=>f.assignee_type==='vendor').reduce((sum,f)=>sum+Number(f.amount||0),0))):'')+
'</div></section><section class="dash-panel"><div class="dash-panel-heading"><div><h2>Financial report</h2><p>Create a PDF summary for your selected date range.</p></div><span class="pdf-mark">PDF</span></div><div class="dash-date-fields"><div class="field"><label>From date</label><input id="pdfFrom" type="date" value="'+new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString().slice(0,10)+'"></div><div class="field"><label>To date</label><input id="pdfTo" type="date" value="'+new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)+'"></div></div><div class="actions"><button class="btn gold" id="makePdf">Create PDF</button><button class="btn soft" id="sendPdfWhatsApp">Create PDF &amp; Open WhatsApp</button>'+(isAdmin()?'<button class="btn soft" id="waFromDashboard">WhatsApp report</button>':'')+'<button class="btn soft" id="goReports">More reports</button></div><div id="pdfMsg"></div></section>'+
'<section class="dash-panel recent-panel"><div class="dash-panel-heading"><div><h2>Recent transactions</h2><p>Latest activity across your visible records.</p></div><button class="btn soft" id="dashAllTransactions">View all</button></div>'+(recent?'<div class="dash-table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Payee</th><th>Amount</th><th>Status</th></tr></thead><tbody>'+recent+'</tbody></table></div>':'<div class="empty">No transactions yet</div>')+'</section>';
$('#retryDataLoad')?.addEventListener('click',async()=>{const b=$('#retryDataLoad');if(b){b.disabled=true;b.textContent='Loading…'}dataLoadIssues=[];await loadAll(sessionEpoch,orgId);render()});$('#openPLDashboard')?.addEventListener('click',()=>navigateTo('P&L Accounts'));$('#makePdf').onclick=()=>generateFinancialPDF('share');$('#sendPdfWhatsApp').onclick=startWhatsAppPdfFlow;
$('#waFromDashboard')?.addEventListener('click',()=>{page='WhatsApp Reports';render()});$('#goReports').onclick=()=>{page='Reports';render()};$('#dashAllTransactions').onclick=()=>{page='Transactions';render()};return}
if(page==='Transactions'){
 const adminEdit=isAdmin();let removalCredentials=null;
 const headers=['Transaction ID','Date','Type','Payee','Worker','Added by','Category','Amount','Mode','Event','Status','Worker fund'];if(adminEdit)headers.push('Actions');
 const grouped={};rows.transactions.forEach(t=>{const key=String(t.transaction_date||'').slice(0,7)||'undated';(grouped[key]??=[]).push(t)});
 const monthKeys=Object.keys(grouped).sort((a,b)=>b.localeCompare(a));
 const body=monthKeys.map(key=>{
  const items=grouped[key],approved=items.filter(t=>t.status==='approved');
  const income=approved.filter(t=>String(t.transaction_type||'').toLowerCase()==='income').reduce((sum,t)=>sum+(Number(t.amount)||0),0);
  const expense=approved.filter(t=>String(t.transaction_type||'').toLowerCase()==='expense').reduce((sum,t)=>sum+(Number(t.amount)||0),0);
  const monthLabel=key==='undated'?'Date not set':new Date(Number(key.slice(0,4)),Number(key.slice(5,7))-1,1).toLocaleDateString('en-IN',{month:'long',year:'numeric'});
  const heading='<tr class="transaction-month-row"><td colspan="'+headers.length+'"><div class="transaction-month-heading"><strong>'+esc(monthLabel)+'</strong><span class="transaction-month-totals"><span class="month-income">Income: '+money(income)+'</span><span class="month-expense">Expenses: '+money(expense)+'</span></span></div></td></tr>';
  const records=items.map(t=>{const creator=rows.memberships.find(m=>m.user_id===t.created_by),addedBy=creator?.display_name||creator?.username||'Unknown user',worker=rows.workers.find(w=>w.id===t.worker_id),fundImpact=t.worker_id&&String(t.transaction_type).toLowerCase()==='expense'?(t.status==='approved'?'Deducted '+money(t.amount):t.status==='pending'?'Pending approval':'Not deducted'):'—';return '<tr><td><strong>'+esc(t.transaction_code||'Pending ID')+'</strong></td><td>'+esc(t.transaction_date)+'</td><td>'+esc(t.transaction_type)+'</td><td>'+esc(t.payee)+'</td><td>'+esc(worker?.name||'—')+'</td><td>'+esc(addedBy)+'</td><td>'+esc(t.category)+'</td><td>'+money(t.amount)+'</td><td>'+esc(t.payment_mode)+'</td><td>'+esc(rows.events.find(e=>e.id===t.event_id)?.name||'—')+'</td><td><span class="tag '+esc(t.status)+'">'+esc(t.status)+'</span></td><td>'+esc(fundImpact)+'</td>'+(adminEdit?'<td><div class="actions transaction-actions"><button type="button" class="btn soft" data-edit-txn="'+esc(t.id)+'">Edit</button>'+(removalCredentials?'<button type="button" class="btn danger" data-confirm-remove-txn="'+esc(t.id)+'">Delete</button>':'')+'</div></td>':'')+'</tr>'}).join('');
  return heading+records;
 }).join('');
 const archived=adminEdit?(rows.transactionArchive||[]).map(a=>{const t=a.transaction_snapshot||{};return '<tr><td>'+esc(a.removed_at?new Date(a.removed_at).toLocaleString('en-IN'):'—')+'</td><td>'+esc(t.transaction_date||'—')+'</td><td>'+esc(t.transaction_type||'—')+'</td><td>'+esc(t.payee||'—')+'</td><td>'+money(t.amount||0)+'</td><td>'+esc(t.category||'—')+'</td><td>'+esc(rows.memberships.find(m=>m.user_id===a.removed_by)?.display_name||'Admin')+'</td></tr>'}).join(''):'';
 v.innerHTML='<div class="page-head"><h1>Transactions</h1><div class="actions">'+(can('transactions','add')?'<button class="btn gold" id="addTxn">+ Add transaction</button>':'')+(adminEdit?'<button class="btn soft" id="unlockTxnRemoval">Remove transaction</button><button class="btn soft" id="toggleTxnHistory">Removed transaction history ('+(rows.transactionArchive||[]).length+')</button>':'')+'</div></div><div id="formArea"></div>'+table(headers,body||'<tr><td colspan="'+headers.length+'">No transactions yet</td></tr>')+(adminEdit?'<div class="panel transaction-history-panel" id="transactionHistoryPanel" hidden><h2>Removed transaction history</h2><p class="muted">Removed transactions are retained here for audit purposes.</p>'+table(['Removed at','Original date','Type','Payee','Amount','Category','Removed by'],archived||'<tr><td colspan="7">No transactions have been removed.</td></tr>')+'</div>':'');
 $('#addTxn')?.addEventListener('click',transactionForm);
 $('#toggleTxnHistory')?.addEventListener('click',()=>{const panel=$('#transactionHistoryPanel');panel.hidden=!panel.hidden});
 if(adminEdit){
  v.querySelectorAll('[data-edit-txn]').forEach(b=>b.addEventListener('click',()=>{const record=rows.transactions.find(t=>t.id===b.dataset.editTxn);if(record)transactionEditForm(record)}));
  $('#unlockTxnRemoval').onclick=()=>{const area=$('#formArea');area.innerHTML='<div class="panel"><h2>Unlock transaction removal</h2><p class="muted">Enter admin credentials to reveal Delete options. Cancel closes this mode without deleting anything.</p><form id="unlockTxnRemovalForm"><div class="form-grid"><div class="field"><label>Admin User ID</label><input name="username" required autocomplete="username" autocapitalize="characters"></div><div class="field"><label>Admin password</label><input name="password" type="password" required autocomplete="current-password"></div></div><div class="actions"><button class="btn gold" type="submit">Verify &amp; show delete options</button><button class="btn soft" type="button" id="cancelTxnRemoval">Cancel</button></div><div id="unlockTxnRemovalMsg"></div></form></div>';
   $('#cancelTxnRemoval').onclick=()=>{removalCredentials=null;area.innerHTML='<div class="notice">No transaction removed.</div>';v.querySelectorAll('[data-confirm-remove-txn]').forEach(x=>x.remove());$('#unlockTxnRemoval').textContent='Remove transaction'};
   $('#unlockTxnRemovalForm').onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),username=String(fd.get('username')||'').trim().toUpperCase(),password=String(fd.get('password')||''),button=e.currentTarget.querySelector('button[type="submit"]'),box=$('#unlockTxnRemovalMsg');button.disabled=true;button.textContent='Verifying…';let verified;try{verified=await invokeAdminEdit({mode:'verify_transaction_removal',org_id:orgId,username,password})}catch(error){verified={error:{message:error?.message||'Could not reach the transaction-removal verification service.'},data:{}}}if(verified.error||!verified.data?.verified||verified.data?.action!=='transaction_removal_verification_v2'){const outdated=verified.data?.verified&&verified.data?.action!=='transaction_removal_verification_v2';box.innerHTML=msg(outdated?'The transaction-removal service is outdated. Deploy the latest admin-edit-transaction function in Supabase, then refresh TYAARA.':(verified.data?.error||verified.error?.message||'Admin verification failed. Check the User ID and password.'));button.disabled=false;button.textContent='Verify & show delete options';return}removalCredentials={username,password};$('#unlockTxnRemoval').textContent='Removal unlocked';if(!$('#cancelTxnRemovalMode'))$('#unlockTxnRemoval').insertAdjacentHTML('afterend','<button type="button" class="btn soft" id="cancelTxnRemovalMode">Cancel</button>');$('#cancelTxnRemovalMode').onclick=()=>{removalCredentials=null;v.querySelectorAll('[data-confirm-remove-txn]').forEach(x=>x.remove());$('#cancelTxnRemovalMode')?.remove();$('#unlockTxnRemoval').textContent='Remove transaction';$('#formArea').innerHTML='<div class="notice">No transaction removed.</div>'};$('#formArea').innerHTML='<div class="notice">Removal mode is active. Choose Delete beside one transaction, or Cancel to close without removing anything.</div>';v.querySelectorAll('tr').forEach(row=>{const edit=row.querySelector('[data-edit-txn]');if(edit&&!edit.parentElement.querySelector('[data-confirm-remove-txn]'))edit.insertAdjacentHTML('afterend','<button type="button" class="btn danger" data-confirm-remove-txn="'+edit.dataset.editTxn+'">Delete</button>')});wireDeleteButtons()};
  };
  function wireDeleteButtons(){v.querySelectorAll('[data-confirm-remove-txn]').forEach(b=>b.onclick=async()=>{const record=rows.transactions.find(t=>t.id===b.dataset.confirmRemoveTxn);if(!record||!removalCredentials)return;if(!confirm('Are you sure you want to delete transaction '+(record.transaction_code||'')+'? A copy will be saved in Removed transaction history.'))return;b.disabled=true;b.textContent='Deleting…';const result=await invokeAdminEdit({mode:'delete',org_id:orgId,transaction_id:record.id,username:removalCredentials.username,password:removalCredentials.password});if(result.error||!result.data?.success){alert(result.data?.error||result.error?.message||'Transaction could not be removed.');b.disabled=false;b.textContent='Delete';return}await loadAll();render()})}
 }
 return;
}
if(page==='Approvals'){v.innerHTML=`<div class="page-head"><h1>Approval queue</h1></div>${table(['Date','Type','Payee','Category','Amount','Submitted by','Action'],rows.transactions.filter(t=>t.status==='pending').map(t=>`<tr><td>${esc(t.transaction_date)}</td><td>${esc(t.transaction_type)}</td><td>${esc(t.payee)}</td><td>${esc(t.category)}</td><td>${money(t.amount)}</td><td>${esc(t.created_by)}</td><td><div class="actions"><button class="btn" data-approve="${t.id}">Approve</button><button class="btn danger" data-reject="${t.id}">Reject</button></div></td></tr>`).join(''))}`;document.querySelectorAll('[data-approve]').forEach(b=>b.onclick=()=>decide(b.dataset.approve,'approved'));document.querySelectorAll('[data-reject]').forEach(b=>b.onclick=()=>decide(b.dataset.reject,'rejected'));return}
if(page==='Fund Assignments'){
 if(!isAdmin()){v.innerHTML='<div class="notice">Fund assignments are available to administrators only.</div>';return;}
 const assignments=rows.fundAssignments||[];
 let fundRemovalUnlocked=false;
 let fundRemovalCredentials=null;
 const total=assignments.reduce((n,a)=>n+Number(a.amount||0),0);
 const linkedExpenses=rows.transactions.filter(t=>t.status==='approved'&&String(t.transaction_type).toLowerCase()==='expense'&&(t.worker_id||t.vendor_id));
 const spent=linkedExpenses.reduce((n,t)=>n+Number(t.amount||0),0);
 const pending=rows.transactions.filter(t=>t.status==='pending'&&String(t.transaction_type).toLowerCase()==='expense'&&(t.worker_id||t.vendor_id)).reduce((n,t)=>n+Number(t.amount||0),0);
 const workerTotal=assignments.filter(a=>a.assignee_type==='worker').reduce((n,a)=>n+Number(a.amount||0),0);
 const vendorTotal=assignments.filter(a=>a.assignee_type==='vendor').reduce((n,a)=>n+Number(a.amount||0),0);
 const nameOf=a=>a.assignee_type==='worker'?(rows.workers.find(x=>x.id===a.worker_id)?.name||'Worker record unavailable'):(rows.vendors.find(x=>x.id===a.vendor_id)?.name||'Vendor record unavailable');
 const eventOf=a=>a.event_id?(rows.events.find(x=>x.id===a.event_id)?.name||'Event unavailable'):'—';
 const list=assignments.map(a=>'<tr><td>'+formatFundDate(a.assignment_date)+'</td><td><span class="tag">'+(a.assignee_type==='worker'?'Worker':'Vendor')+'</span></td><td>'+esc(nameOf(a))+'</td><td>'+esc(eventOf(a))+'</td><td><strong>'+money(a.amount)+'</strong></td><td><div class="actions"><button class="btn soft" type="button" data-edit-fund="'+esc(a.id)+'">Edit</button>'+(fundRemovalUnlocked?'<button class="btn danger" type="button" data-remove-fund="'+esc(a.id)+'">Delete</button>':'')+'</div></td></tr>').join('');
 v.innerHTML='<div class="page-head"><div><h1>Fund Assignments</h1><p class="muted">A dated record for every amount assigned to a worker or vendor.</p></div><div class="actions"><button class="btn gold" id="newFundAssignment">+ New assignment</button><button class="btn soft" id="unlockFundRemoval">Remove assignment</button><button class="btn soft" id="toggleFundHistory">Removed assignment history ('+(rows.fundAssignmentArchive||[]).length+')</button></div></div><div class="worker-fund-overview"><div><span>Total assigned</span><strong>'+money(total)+'</strong></div><div><span>Approved spent</span><strong>'+money(spent)+'</strong></div><div><span>Remaining balance</span><strong>'+money(total-spent)+'</strong></div><div><span>Pending expenses</span><strong>'+money(pending)+'</strong></div><div><span>Workers assigned</span><strong>'+money(workerTotal)+'</strong></div><div><span>Vendors assigned</span><strong>'+money(vendorTotal)+'</strong></div></div><div id="formArea"></div><div class="panel"><h2>Assignment history</h2><div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Assigned to</th><th>Event</th><th>Amount</th><th>Action</th></tr></thead><tbody>'+(list||'<tr><td colspan="6">No fund assignments yet.</td></tr>')+'</tbody></table></div></div>';
 $('#newFundAssignment').onclick=()=>fundAssignmentForm();
 v.querySelectorAll('[data-edit-fund]').forEach(b=>b.onclick=()=>fundAssignmentForm(assignments.find(a=>a.id===b.dataset.editFund)));
 $('#toggleFundHistory').onclick=()=>{let panel=$('#fundAssignmentHistoryPanel');if(panel){panel.hidden=!panel.hidden;return}const archived=rows.fundAssignmentArchive||[];const html=archived.map(a=>{const x=a.assignment_snapshot||{};const who=x.assignee_type==='worker'?(rows.workers.find(w=>w.id===x.worker_id)?.name||'Worker'):(rows.vendors.find(w=>w.id===x.vendor_id)?.name||'Vendor');return '<tr><td>'+formatFundDateTime(a.removed_at)+'</td><td>'+formatFundDate(x.assignment_date)+'</td><td>'+esc(who)+'</td><td>'+money(x.amount||0)+'</td></tr>'}).join('');const p=document.createElement('div');p.id='fundAssignmentHistoryPanel';p.className='panel';p.innerHTML='<h2>Removed fund assignment history</h2>'+table(['Removed at','Assignment date','Assigned to','Amount'],html||'<tr><td colspan="4">No removed assignments.</td></tr>');$('#view').appendChild(p)};
 $('#unlockFundRemoval').onclick=()=>{const area=$('#formArea');area.innerHTML='<div class="panel"><h2>Admin verification</h2><form id="fundRemoveVerify"><div class="form-grid"><div class="field"><label>Admin User ID</label><input name="username" required></div><div class="field"><label>Admin password</label><input name="password" type="password" required></div></div><div class="actions"><button class="btn gold" type="submit">Verify &amp; show Delete options</button><button class="btn soft" type="button" id="cancelFundRemoval">Cancel</button></div><div id="fundRemoveMsg"></div></form></div>';$('#cancelFundRemoval').onclick=()=>{fundRemovalUnlocked=false;fundRemovalCredentials=null;area.innerHTML='<div class="notice">No fund assignment removed.</div>';v.querySelectorAll('[data-remove-fund]').forEach(x=>x.remove())};$('#fundRemoveVerify').onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),username=String(fd.get('username')||'').trim().toUpperCase(),password=String(fd.get('password')||''),b=e.currentTarget.querySelector('button[type="submit"]');if(!b){$('#fundRemoveMsg').innerHTML=msg('Verification button is unavailable. Please reopen this option.');return}b.disabled=true;b.textContent='Verifying…';const result=await invokeAdminEdit({mode:'verify',org_id:orgId,username,password});if(result.error||!result.data?.verified){$('#fundRemoveMsg').innerHTML=msg(result.data?.error||result.error?.message||'Admin verification failed');b.disabled=false;return}fundRemovalUnlocked=true;fundRemovalCredentials={username,password};area.innerHTML='<div class="notice">Removal unlocked. Select Delete beside an assignment, or Cancel.</div>';v.querySelectorAll('[data-edit-fund]').forEach(edit=>edit.insertAdjacentHTML('afterend','<button class="btn danger" type="button" data-remove-fund="'+edit.dataset.editFund+'">Delete</button>'));wireFundAssignmentDeletes()}};
 function wireFundAssignmentDeletes(){v.querySelectorAll('[data-remove-fund]').forEach(b=>b.onclick=async()=>{const a=assignments.find(x=>x.id===b.dataset.removeFund);if(!a||!fundRemovalCredentials)return;if(!confirm('Are you sure you want to remove this assignment of '+money(a.amount)+'? A copy will be saved in history.'))return;b.disabled=true;b.textContent='Removing…';const result=await invokeAdminEdit({mode:'delete_fund_assignment',org_id:orgId,assignment_id:a.id,username:fundRemovalCredentials.username,password:fundRemovalCredentials.password});if(result.error||!result.data?.success){alert(result.data?.error||result.error?.message||'Could not remove assignment');b.disabled=false;b.textContent='Delete';return}await loadAll();render()})}
 return;
}
if(['Events','Vendors','Workers'].includes(page)){
 const key=page.toLowerCase(),allowed=can(key,'add'),editable=key==='events'?isAdmin():can(key,'edit'),deletable=key==='events'?isAdmin():(isAdmin()||perm(key)==='full'),data=rows[key];
 if(key==='workers'||key==='vendors'){
  const noun=key==='workers'?'Worker':'Vendor';
  const cards=data.map(x=>'<article class="person-card"><div class="person-card-heading"><div class="person-card-main"><div class="person-card-title">'+esc(x.name)+'</div><div class="person-card-phone">'+esc(x.phone||'No phone number')+'</div>'+(key==='vendors'?'<div class="person-card-amount"><span>Agreed amount</span><strong>'+money(x.agreed_amount)+'</strong></div>':'')+'</div>'+(isAdmin()?'<button class="btn account-settings-btn" type="button" aria-label="Account settings for '+esc(x.name)+'" data-account-settings="'+esc(x.id)+'">⚙ Account settings</button>':'')+'</div><div class="person-card-actions">'+(editable?'<button class="btn soft" type="button" data-edit-master="'+esc(x.id)+'">Edit details</button>':'')+'</div><div class="account-settings-panel" data-account-panel="'+esc(x.id)+'" hidden><div><strong>Account settings</strong><p>Manage this '+noun.toLowerCase()+' record.</p></div><button class="btn danger" type="button" data-delete-master="'+esc(x.id)+'">Delete account</button></div></article>').join('');
  v.innerHTML='<div class="page-head"><h1>'+page+'</h1>'+(allowed?'<button class="btn gold" id="addMaster">+ Add '+noun.toLowerCase()+'</button>':'')+'</div><div id="formArea"></div><div class="person-list">'+(cards||'<div class="panel empty">No '+key+' added yet.</div>')+'</div>';
  $('#addMaster')?.addEventListener('click',()=>masterForm(key));
  v.querySelectorAll('[data-edit-master]').forEach(b=>b.onclick=()=>masterForm(key,data.find(x=>x.id===b.dataset.editMaster)));
  v.querySelectorAll('[data-account-settings]').forEach(b=>b.onclick=()=>{const panel=v.querySelector('[data-account-panel="'+b.dataset.accountSettings+'"]');if(panel)panel.hidden=!panel.hidden;});
  v.querySelectorAll('[data-delete-master]').forEach(b=>b.onclick=async()=>{
   const record=data.find(x=>x.id===b.dataset.deleteMaster);if(!record)return;
   if(!isAdmin()){alert('Only admins can delete records.');return}
   if(!confirm('Are you sure you want to permanently delete the '+noun.toLowerCase()+' account "'+record.name+'"? This action cannot be undone.'))return;
   b.disabled=true;b.textContent='Deleting…';
   const {error}=await db.from(key).delete().eq('id',record.id).eq('org_id',orgId);
   if(error){alert('Delete failed: '+error.message);b.disabled=false;b.textContent='Delete account';return}
   await loadAll();render();
  });return;
 }
 const linkedToRecords=x=>rows.transactions.some(t=>t.event_id===x.id)||(rows.fundAssignments||[]).some(a=>a.event_id===x.id);
 const heads=['Event','Date','Description'];if(isAdmin())heads.push('Action');
 const body=data.map(x=>{const linked=linkedToRecords(x);return '<tr><td>'+esc(x.name)+'</td><td>'+esc(x.event_date||'—')+'</td><td>'+esc(x.description||'')+'</td>'+(isAdmin()?'<td><div class="actions"><button type="button" class="btn soft" data-edit-event="'+esc(x.id)+'">Edit</button>'+(linked?'<span class="tag">Linked · edit only</span>':'<button type="button" class="btn danger" data-delete-event="'+esc(x.id)+'">Remove</button>')+'</div></td>':'')+'</tr>'}).join('');
 v.innerHTML='<div class="page-head"><div><h1>Events</h1><p class="muted">Unlinked events can be removed. Events connected to transactions or fund assignments can be edited but not removed.</p></div>'+(allowed?'<button class="btn gold" id="addMaster">+ Add event</button>':'')+'</div><div id="formArea"></div>'+table(heads,body);
 $('#addMaster')?.addEventListener('click',()=>masterForm(key));
 if(isAdmin()){
  v.querySelectorAll('[data-edit-event]').forEach(b=>b.onclick=()=>{const record=data.find(x=>x.id===b.dataset.editEvent);if(record)masterForm('events',record)});
  v.querySelectorAll('[data-delete-event]').forEach(b=>b.onclick=()=>{
   const record=data.find(x=>x.id===b.dataset.deleteEvent);if(!record)return;
   if(linkedToRecords(record)){alert('This event is linked to existing records. You can edit it, but cannot remove it.');return}
   if(!confirm('Remove unlinked event "'+record.name+'"? This cannot be undone.'))return;
   const area=$('#formArea');
   area.innerHTML='<div class="panel"><h2>Confirm event removal</h2><p class="muted">Enter your active admin User ID and password. The server will recheck transaction and fund-assignment links before deleting.</p><form id="eventRemoveForm"><div class="form-grid"><div class="field"><label>Admin User ID</label><input name="username" required autocomplete="username" autocapitalize="characters"></div><div class="field"><label>Admin password</label><input name="password" type="password" required autocomplete="current-password"></div></div><div class="actions"><button class="btn danger" type="submit">Verify &amp; remove event</button><button class="btn soft" type="button" id="cancelEventRemove">Cancel</button></div><div id="eventRemoveMsg"></div></form></div>';
   $('#cancelEventRemove').onclick=()=>area.innerHTML='';
   $('#eventRemoveForm').onsubmit=async e=>{
    e.preventDefault();const fd=new FormData(e.currentTarget),username=String(fd.get('username')||'').trim().toUpperCase(),password=String(fd.get('password')||''),button=e.currentTarget.querySelector('button[type="submit"]'),box=$('#eventRemoveMsg');
    button.disabled=true;button.textContent='Verifying & removing…';
    try{
     const result=await invokeAdminEdit({mode:'delete_event',org_id:orgId,event_id:record.id,username,password});
     if(result.error||!result.data?.success){box.innerHTML=msg(result.data?.error||result.error?.message||'Event could not be removed.');button.disabled=false;button.textContent='Verify & remove event';return}
     await loadAll();render();
    }catch(error){box.innerHTML=msg(error?.message||'Could not reach the event-removal service.');button.disabled=false;button.textContent='Verify & remove event'}
   };
  });
 }
 return;
}
if(page==='User Accounts'){employeePage(v);return}if(page==='WhatsApp Reports'){whatsappReportsPage(v);return}if(page==='P&L Accounts'){
 if(!can('transactions')){v.innerHTML='<div class="notice">P&amp;L Accounts are not enabled for this account.</div>';return;}
 const localDateText=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const todayText=localDateText(new Date());
  const normalizePLDate=value=>{const raw=String(value||'').trim();if(/^\d{4}-\d{2}-\d{2}/.test(raw))return raw.slice(0,10);const m=raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);return m?m[3]+'-'+String(m[2]).padStart(2,'0')+'-'+String(m[1]).padStart(2,'0'):''};
  const approvedRows=rows.transactions.filter(t=>String(t.status||'').trim().toLowerCase()==='approved');
  const incomeRows=approvedRows.filter(t=>String(t.transaction_type||'').trim().toLowerCase()==='income');
  const expenseRows=approvedRows.filter(t=>String(t.transaction_type||'').trim().toLowerCase()==='expense');
  const validDates=approvedRows.map(t=>normalizePLDate(t.transaction_date)).filter(Boolean).sort();
  const monthStart=localDateText(new Date(new Date().getFullYear(),new Date().getMonth(),1));
  const defaultFrom=validDates[0]||monthStart;
  const defaultTo=validDates[validDates.length-1]||todayText;
  const calc=(from,to)=>{const inRows=incomeRows.filter(t=>{const d=normalizePLDate(t.transaction_date);return d&&d>=from&&d<=to}),outRows=expenseRows.filter(t=>{const d=normalizePLDate(t.transaction_date);return d&&d>=from&&d<=to});const income=inRows.reduce((n,t)=>n+(Number(t.amount)||0),0),expense=outRows.reduce((n,t)=>n+(Number(t.amount)||0),0);return {income,expense,net:income-expense,inRows,outRows}};
  const data=calc(defaultFrom,defaultTo);

 const rowsFor=(items)=>items.slice().sort((a,b)=>String(b.transaction_date).localeCompare(String(a.transaction_date))).map(t=>'<tr><td>'+esc(t.transaction_date||'—')+'</td><td>'+esc(t.payee||'—')+'</td><td>'+esc(t.category||'—')+'</td><td>'+money(t.amount)+'</td></tr>').join('');
 v.innerHTML='<div class="page-head"><div><h1>Profit &amp; Loss Accounts</h1><p class="muted">A clear statement of approved business income, expenses and net result.</p></div><button class="btn soft" id="plExport">Export CSV</button></div><div class="panel pnl-period"><div class="form-grid"><div class="field"><label>From date</label><input type="date" id="plFrom" value="'+defaultFrom+'"></div><div class="field"><label>To date</label><input type="date" id="plTo" value="'+defaultTo+'"></div></div><div id="plMessage" class="muted">Only approved transactions are included. Pending and rejected entries do not affect the P&amp;L.</div></div><div class="worker-fund-overview pnl-summary"><div><span>Total income</span><strong id="plIncome">'+money(data.income)+'</strong></div><div><span>Total expenses</span><strong id="plExpense">'+money(data.expense)+'</strong></div><div><span>Net profit / (loss)</span><strong id="plNet">'+money(data.net)+'</strong></div></div><div class="panel"><h2>Income statement</h2><div class="table-wrap"><table><thead><tr><th>Income date</th><th>Received from</th><th>Category</th><th>Amount</th></tr></thead><tbody id="plIncomeRows">'+(rowsFor(data.inRows)||'<tr><td colspan="4">No approved income in this period.</td></tr>')+'</tbody></table></div><h2 style="margin-top:24px">Expense statement</h2><div class="table-wrap"><table><thead><tr><th>Expense date</th><th>Paid to</th><th>Category</th><th>Amount</th></tr></thead><tbody id="plExpenseRows">'+(rowsFor(data.outRows)||'<tr><td colspan="4">No approved expenses in this period.</td></tr>')+'</tbody></table></div></div>';
 const updatePL=()=>{const from=$('#plFrom').value,to=$('#plTo').value;if(!from||!to||from>to){$('#plMessage').textContent='Please choose a valid date range.';return}const d=calc(from,to);$('#plMessage').textContent='Showing approved transactions from '+from+' to '+to+'. Pending and rejected entries are excluded.';$('#plIncome').textContent=money(d.income);$('#plExpense').textContent=money(d.expense);$('#plNet').textContent=money(d.net);$('#plNet').parentElement.classList.toggle('pnl-loss',d.net<0);$('#plIncomeRows').innerHTML=rowsFor(d.inRows)||'<tr><td colspan="4">No approved income in this period.</td></tr>';$('#plExpenseRows').innerHTML=rowsFor(d.outRows)||'<tr><td colspan="4">No approved expenses in this period.</td></tr>'};
 $('#plFrom').addEventListener('change',updatePL);$('#plTo').addEventListener('change',updatePL);
 $('#plExport').onclick=()=>{const from=$('#plFrom').value,to=$('#plTo').value;if(!from||!to||from>to){alert('Choose a valid date range first.');return}const d=calc(from,to),lines=[['Statement','Date','Payee','Category','Amount'],...d.inRows.map(t=>['Income',t.transaction_date,t.payee,t.category,t.amount]),...d.outRows.map(t=>['Expense',t.transaction_date,t.payee,t.category,t.amount])];const csv=lines.map(row=>row.map(x=>'"'+String(x??'').replace(/"/g,'""')+'"').join(',')).join('\\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='TYAARA-P-and-L-'+from+'-to-'+to+'.csv';a.click();URL.revokeObjectURL(url)};
 return;
}
if(page==='Reports'){const a=rows.transactions.filter(t=>t.status==='approved');const inc=a.filter(t=>t.transaction_type==='Income').reduce((s,t)=>s+Number(t.amount),0),out=a.filter(t=>t.transaction_type==='Expense').reduce((s,t)=>s+Number(t.amount),0);const today=new Date();const monthStart=new Date(today.getFullYear(),today.getMonth(),1).toISOString().slice(0,10);const todayText=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);v.innerHTML=`<div class="page-head"><h1>Reports & analytics</h1><button class="btn soft" id="csv">Export transactions CSV</button></div><div class="panel"><h2>Financial report PDF</h2><p class="muted">Choose a date range. TYAARA will calculate totals from your visible transactions and create a PDF on this device.</p><div class="form-grid"><div class="field"><label>From date</label><input id="pdfFrom" type="date" value="${monthStart}"></div><div class="field"><label>To date</label><input id="pdfTo" type="date" value="${todayText}"></div></div><div class="actions"><button class="btn gold" id="makePdf">Create PDF &amp; Share</button><button class="btn soft" id="sendPdfWhatsApp">Create PDF &amp; Open WhatsApp</button>${isAdmin()?'<button class="btn soft" id="waFromReports">WhatsApp report</button>':''}</div><div id="pdfMsg"></div></div><div class="grid">${stat('Total approved income',money(inc))}${stat('Total approved expense',money(out))}${stat('Net',money(inc-out))}${stat('Pending',rows.transactions.filter(t=>t.status==='pending').length)}</div><div class="notice">Reports include only records visible to your account. Only approved transactions affect financial totals.</div>`;$('#csv').onclick=exportCsv;$('#makePdf').onclick=()=>generateFinancialPDF('share');$('#sendPdfWhatsApp').onclick=startWhatsAppPdfFlow;$('#waFromReports')?.addEventListener('click',()=>{page='WhatsApp Reports';render()})}}
function transactionForm(){
 const f=$('#formArea');
 const localDate=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
 f.innerHTML=`<div class="panel"><h2>Submit transaction</h2><form id="txnForm">
 <div class="form-grid">
 <div class="field"><label>Date</label><input name="transaction_date" type="date" value="${localDate}" required></div>
 <div class="field"><label>Type</label><select name="transaction_type"><option>Expense</option><option>Income</option></select></div>
 <div class="field"><label>Party type</label><select name="party_type" id="partyType"><option value="general">Other / General</option><option value="vendor">Vendor</option><option value="worker">Worker</option></select></div>
 <div class="field" id="partyWrap" style="display:none"><label id="partyLabel">Select party</label><select id="partyId"><option value="">Choose record</option></select></div>
 <div class="field"><label>Payee</label><input name="payee" id="payee" required></div>
 <div class="field"><label>Category</label><input name="category" placeholder="Catering, decoration, travel…" required></div>
 <div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="0.01" step="0.01" required></div>
 <div class="field"><label>Payment mode</label><select name="payment_mode">${['Cash','GPay','PhonePe','Paytm','Bank transfer','UPI','Card','Other'].map(x=>`<option>${x}</option>`).join('')}</select></div>
 <div class="field"><label>Event</label><select name="event_id"><option value="">No event selected</option>${rows.events.map(e=>`<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></div>
 <div class="field"><label>Receipt / photo</label><input name="receipt" type="file" accept="image/*,.pdf"></div>
 <div class="field wide"><label>Description</label><textarea name="description" rows="2"></textarea></div>
 </div><div class="actions"><button class="btn gold" type="submit">Submit for approval</button><button class="btn soft" type="button" id="cancelForm">Cancel</button></div><div id="txnMsg"></div></form></div>`;
 const form=$('#txnForm'),partyType=$('#partyType'),partyId=$('#partyId'),partyWrap=$('#partyWrap'),payee=$('#payee');
 function updateParty(){
  const kind=partyType.value,list=kind==='vendor'?rows.vendors:kind==='worker'?rows.workers:[];
  partyWrap.style.display=kind==='general'?'none':'block';
  $('#partyLabel').textContent=kind==='vendor'?'Select vendor':'Select worker';
  partyId.innerHTML='<option value="">Choose record</option>'+list.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
  if(kind==='general'){partyId.value='';}
  else if(!list.length)$('#txnMsg').innerHTML=msg('No '+kind+' records found. Add one first.');
 }
 partyType.onchange=updateParty;
 partyId.onchange=()=>{
  const list=partyType.value==='vendor'?rows.vendors:rows.workers;
  const selected=list.find(x=>x.id===partyId.value);
  if(selected)payee.value=selected.name;
 };
 $('#cancelForm').onclick=()=>f.innerHTML='';
 form.onsubmit=async e=>{
  e.preventDefault();
  const fd=new FormData(form),kind=fd.get('party_type');
  if(kind!=='general'&&!partyId.value){$('#txnMsg').innerHTML=msg('Please select a '+kind+'.');return;}
  const file=fd.get('receipt'),payload={
   org_id:orgId,transaction_date:fd.get('transaction_date'),transaction_type:fd.get('transaction_type'),
   payee:fd.get('payee'),category:fd.get('category'),amount:Number(fd.get('amount')),
   payment_mode:fd.get('payment_mode'),event_id:fd.get('event_id')||null,
   description:fd.get('description'),worker_id:kind==='worker'?partyId.value:null,vendor_id:kind==='vendor'?partyId.value:null,created_by:user.id,status:'pending'
  };
  const b=form.querySelector('button[type="submit"]');b.disabled=true;b.textContent='Submitting…';
  const {data,error}=await db.from('transactions').insert(payload).select().single();
  if(error){$('#txnMsg').innerHTML=msg(error.message);b.disabled=false;b.textContent='Submit for approval';return;}
  if(file&&file.size){
   const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_'),path=`${orgId}/${data.id}/${Date.now()}_${safe}`;
   const up=await db.storage.from('tyaara-receipts').upload(path,file,{upsert:false});
   if(up.error){$('#txnMsg').innerHTML=msg('Transaction submitted, but receipt upload failed: '+up.error.message);b.disabled=false;return;}
   const rec=await db.from('transaction_receipts').insert({org_id:orgId,transaction_id:data.id,storage_path:path,original_filename:file.name,mime_type:file.type,uploaded_by:user.id});
   if(rec.error)$('#txnMsg').innerHTML=msg('Transaction submitted; receipt metadata could not be saved: '+rec.error.message);
  }
  await loadAll();page='Transactions';render();
 };
}
function fundAssignmentForm(record=null){
 if(!isAdmin())return;
 const f=$('#formArea'),editing=!!record;
 const localDate=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
 const type=record?.assignee_type||'worker';
 f.innerHTML=`<div class="panel"><h2>${editing?'Edit fund assignment':'New fund assignment'}</h2><form id="fundAssignmentForm"><div class="form-grid">
 <div class="field"><label>Assign to</label><select name="assignee_type" id="fundAssigneeType"><option value="worker" ${type==='worker'?'selected':''}>Worker</option><option value="vendor" ${type==='vendor'?'selected':''}>Vendor</option></select></div>
 <div class="field"><label id="fundPersonLabel">${type==='worker'?'Worker name':'Vendor name'}</label><select name="person_id" id="fundPerson" required><option value="">Choose ${type}</option>${(type==='worker'?rows.workers:rows.vendors).map(x=>'<option value="'+x.id+'" '+((type==='worker'?record?.worker_id:record?.vendor_id)===x.id?'selected':'')+'>'+esc(x.name)+'</option>').join('')}</select></div>
 <div class="field"><label>Assignment date</label><input name="assignment_date" type="date" value="${esc(record?.assignment_date||localDate)}" required></div>
 <div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="0.01" step="0.01" value="${record?Number(record.amount):''}" placeholder="Enter amount" required></div>
 <div class="field"><label>Event (optional)</label><select name="event_id"><option value="">No event selected</option>${rows.events.map(e=>'<option value="'+e.id+'" '+(record?.event_id===e.id?'selected':'')+'>'+esc(e.name)+'</option>').join('')}</select></div>
 </div><div class="actions"><button class="btn gold" type="submit">${editing?'Save changes':'Save assignment'}</button><button class="btn soft" type="button" id="cancelFundForm">Cancel</button></div><div id="fundFormMsg"></div></form></div>`;
 const form=$('#fundAssignmentForm'),kind=$('#fundAssigneeType'),person=$('#fundPerson');
 function refreshPeople(){const list=kind.value==='worker'?rows.workers:rows.vendors;$('#fundPersonLabel').textContent=kind.value==='worker'?'Worker name':'Vendor name';person.innerHTML='<option value="">Choose '+kind.value+'</option>'+list.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');}
 kind.onchange=refreshPeople;
 $('#cancelFundForm').onclick=()=>f.innerHTML='';
 form.onsubmit=async e=>{
  e.preventDefault();const fd=new FormData(form),assignee=fd.get('assignee_type'),personId=fd.get('person_id'),amount=Number(fd.get('amount'));
  if(!personId){$('#fundFormMsg').innerHTML=msg('Select a worker or vendor.');return}
  if(!Number.isFinite(amount)||amount<=0){$('#fundFormMsg').innerHTML=msg('Enter an amount greater than zero.');return}
  const payload={org_id:orgId,assignee_type:assignee,worker_id:assignee==='worker'?personId:null,vendor_id:assignee==='vendor'?personId:null,assignment_date:fd.get('assignment_date'),amount,event_id:fd.get('event_id')||null};
  const b=form.querySelector('button[type="submit"]');b.disabled=true;b.textContent=editing?'Saving…':'Saving…';
  const result=editing?await db.from('fund_assignments').update(payload).eq('id',record.id).eq('org_id',orgId):await db.from('fund_assignments').insert({...payload,created_by:user.id});
  if(result.error){$('#fundFormMsg').innerHTML=msg('Could not save assignment: '+result.error.message);b.disabled=false;b.textContent=editing?'Save changes':'Save assignment';return}
  await loadAll();page='Fund Assignments';render();
 };
}
async function assignWorkerFunds(worker){
 if(!isAdmin()||!worker){alert('Only admins can assign worker funds.');return}
 const current=rows.workerFunds.find(x=>x.worker_id===worker.id),amount=prompt('Enter the NEW assignment amount for '+worker.name+' (₹):');
 if(amount===null)return;
 const value=Number(String(amount).replace(/,/g,''));
 if(!Number.isFinite(value)||value<=0){alert('Enter an amount greater than zero.');return}
 const date=prompt('Enter assignment date (YYYY-MM-DD):',new Date().toISOString().slice(0,10));
 if(date===null)return;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+'T00:00:00'))){alert('Enter a valid date in YYYY-MM-DD format.');return}
 const total=Number(current?.allocated_amount||0)+value;
 const {error}=await db.from('worker_fund_allocations').upsert({org_id:orgId,worker_id:worker.id,allocated_amount:total,assignment_date:date,created_by:user.id},{onConflict:'org_id,worker_id'});
 if(error){alert('Could not save assigned funds: '+error.message);return}
 await loadAll();render();
}
function masterForm(key,record=null){
 const labels={events:['Event name','Event date','Description'],vendors:['Vendor name','Phone','Agreed amount'],workers:['Worker name','Phone']};
 if(key==='events'&&record&&!isAdmin()){alert('Only admins can edit events.');return}
 if(!isAdmin()&&!can(key,record?'edit':'add')){alert('You do not have permission to '+(record?'edit':'add')+' this record.');return}
 const f=$('#formArea'),editing=!!record,amountName='agreed_amount';
 f.innerHTML=`<div class="panel"><h2>${editing?'Edit':'Add'} ${key.slice(0,-1)}</h2><form id="masterForm">
 <div class="form-grid"><div class="field"><label>${labels[key][0]}</label><input name="name" required maxlength="120" value="${esc(record?.name||'')}"></div>
 <div class="field"><label>${labels[key][1]}</label><input name="${key==='events'?'event_date':'phone'}" ${key==='events'?'type="date"':'type="tel"'} value="${esc(key==='events'?(record?.event_date||''):(record?.phone||''))}"></div>
 ${key==='workers'?'':`<div class="field wide"><label>${labels[key][2]}</label><input name="${key==='events'?'description':amountName}" ${key==='events'?'':'type="number" min="0" step="0.01"'} value="${esc(key==='events'?(record?.description||''):(record?.[amountName]??''))}"></div>`}</div>
 <div class="actions"><button type="submit" class="btn gold">${editing?'Save changes':'Save'}</button><button class="btn soft" type="button" id="cancelMaster">Cancel</button></div><div id="masterMsg"></div></form></div>`;
 $('#cancelMaster').onclick=()=>f.innerHTML='';
 $('#masterForm').onsubmit=async e=>{
  e.preventDefault();if(key==='events'&&editing&&!isAdmin()){ $('#masterMsg').innerHTML=msg('Only admins can edit events.');return}
  const fd=new FormData(e.currentTarget),payload={name:String(fd.get('name')||'').trim()};
  if(!payload.name){$('#masterMsg').innerHTML=msg('Enter a name.');return}
  if(key==='events'){payload.event_date=fd.get('event_date')||null;payload.description=String(fd.get('description')||'').trim()}
  else{payload.phone=String(fd.get('phone')||'').trim();if(key==='vendors'){payload[amountName]=Number(fd.get(amountName)||0);if(!Number.isFinite(payload[amountName])||payload[amountName]<0){$('#masterMsg').innerHTML=msg('Enter a valid amount.');return}}}
  const button=e.currentTarget.querySelector('button[type="submit"]');button.disabled=true;button.textContent=editing?'Saving…':'Adding…';
  try{
   const query=editing?db.from(key).update(payload).eq('id',record.id).eq('org_id',orgId):db.from(key).insert({...payload,org_id:orgId,created_by:user.id});
   const {error}=await query;
   if(error){$('#masterMsg').innerHTML=msg((editing?'Update':'Create')+' failed: '+error.message);button.disabled=false;button.textContent=editing?'Save changes':'Save';return}
   await loadAll();render();
  }catch(error){$('#masterMsg').innerHTML=msg(error?.message||'The record could not be saved.');button.disabled=false;button.textContent=editing?'Save changes':'Save'}
 };
}
async function invokeAdminEdit(body){
 let sessionResult=await db.auth.getSession();
 let session=sessionResult.data?.session||null;
 const expiresSoon=!session?.access_token||!session.expires_at||session.expires_at*1000<Date.now()+60000;
 if(expiresSoon){
  const refreshed=await db.auth.refreshSession();
  if(refreshed.error||!refreshed.data?.session)throw new Error("Your TYAARA login session needs renewal. Please sign out and sign in again.");
  session=refreshed.data.session;
 }
 if(!session?.access_token)throw new Error("No active TYAARA login session. Please sign in again.");
 const response=await fetch(SUPABASE_URL+'/functions/v1/admin-edit-transaction',{
  method:'POST',
  cache:'no-store',
  headers:{
   'Content-Type':'application/json',
   'apikey':SUPABASE_PUBLISHABLE_KEY,
   'Authorization':'Bearer '+session.access_token
  },
  body:JSON.stringify(body)
 });
 let data={};
 try{data=await response.json()}catch(_){data={error:'The server returned an unreadable response.'}}
 return {data,error:response.ok?null:{message:data?.error||('Edge Function returned HTTP '+response.status),status:response.status,context:{clone:()=>({json:async()=>data,text:async()=>JSON.stringify(data)})}}};
}
function transactionRemoveForm(record){
 if(!isAdmin()){alert('Only TYAARA admins can remove transactions.');return}
 const area=$('#formArea');if(!area)return;
 area.innerHTML='<div class="panel"><h2>Admin verification required</h2><p class="muted">Enter an active admin User ID and password to unlock transaction removal.</p><form id="txnRemoveVerify"><div class="form-grid"><div class="field"><label>Admin User ID</label><input name="username" autocomplete="username" autocapitalize="characters" required></div><div class="field"><label>Admin password</label><input name="password" type="password" autocomplete="current-password" required></div></div><div class="actions"><button class="btn gold" type="submit">Verify &amp; continue</button><button class="btn soft" type="button" id="cancelTxnRemove">Cancel</button></div><div id="txnRemoveMsg"></div></form></div>';
 $('#cancelTxnRemove').onclick=()=>area.innerHTML='';
 $('#txnRemoveVerify').onsubmit=async e=>{
  e.preventDefault();const fd=new FormData(e.currentTarget),username=String(fd.get('username')||'').trim().toUpperCase(),password=String(fd.get('password')||''),button=e.currentTarget.querySelector('button[type="submit"]'),box=$('#txnRemoveMsg');
  button.disabled=true;button.textContent='Verifying…';
  const verified=await invokeAdminEdit({mode:'verify',org_id:orgId,username,password});
  if(verified.error||!verified.data?.verified){box.innerHTML=msg(verified.data?.error||verified.error?.message||'Admin verification failed.');button.disabled=false;button.textContent='Verify & continue';return}
  if(!confirm('Are you sure you want to remove this transaction? A full copy will be saved in Removed transaction history.')){area.innerHTML='';return}
  button.textContent='Removing…';
  const result=await invokeAdminEdit({mode:'delete',org_id:orgId,transaction_id:record.id,username,password});
  if(result.error||!result.data?.success){box.innerHTML=msg(result.data?.error||result.error?.message||'Transaction could not be removed.');button.disabled=false;button.textContent='Verify & continue';return}
  await loadAll();render();
 };
}
function transactionEditForm(record){
 if(!isAdmin()){alert('Only TYAARA admins can edit transactions.');return}
 const area=$('#formArea');if(!area)return;
 let verifiedCredentials=null;
 const clear=()=>{if(verifiedCredentials)verifiedCredentials.password='';verifiedCredentials=null};
 area.innerHTML=`<div class="panel"><h2>Admin verification required</h2><p class="muted">Enter an active admin User ID and password created in TYAARA. The person currently signed in must also be an admin.</p><form id="txnAdminVerify"><div class="form-grid"><div class="field"><label>Admin User ID</label><input name="username" autocomplete="username" autocapitalize="characters" required></div><div class="field"><label>Admin password</label><input name="password" type="password" autocomplete="current-password" required></div></div><div class="actions"><button class="btn gold" type="submit">Verify & Continue</button><button class="btn soft" type="button" id="cancelTxnEdit">Cancel</button></div><div id="txnEditMsg"></div></form></div>`;
 $('#cancelTxnEdit').onclick=()=>{clear();area.innerHTML=''};
 $('#txnAdminVerify').onsubmit=async e=>{
  e.preventDefault();const fd=new FormData(e.currentTarget),username=String(fd.get('username')||'').trim().toUpperCase(),password=String(fd.get('password')||''),button=e.currentTarget.querySelector('button[type="submit"]'),msgBox=$('#txnEditMsg');
  if(!isAdmin()){msgBox.innerHTML=msg('Your admin session is no longer active. Sign in again.');return}
  button.disabled=true;button.textContent='Verifying…';
  let verifyResult;
  try {
   verifyResult=await invokeAdminEdit({mode:'verify',org_id:orgId,username,password});
  } catch(invokeError) {
   verifyResult={error:invokeError};
  }
  const {data,error}=verifyResult||{};
  let serverMessage=data?.error||'';
  if(error?.context&&typeof error.context.clone==='function'){
   try{const payload=await error.context.clone().json();serverMessage=payload?.error||payload?.message||serverMessage;if(payload?.diagnostic)serverMessage+=' — '+(typeof payload.diagnostic==='string'?payload.diagnostic:JSON.stringify(payload.diagnostic))}
   catch{try{serverMessage=await error.context.clone().text()||serverMessage}catch{}}
  }
  if(error||!data?.verified){
   msgBox.innerHTML=msg(serverMessage||error?.message||'Admin verification failed. Please check the admin User ID and password.');
   button.disabled=false;button.textContent='Verify & Continue';return
  }
  verifiedCredentials={username,password};showEditor();
 };
 function showEditor(){
  const eventOptions='<option value="">No event selected</option>'+rows.events.map(e=>'<option value="'+esc(e.id)+'" '+(e.id===record.event_id?'selected':'')+'>'+esc(e.name)+'</option>').join('');
  area.innerHTML=`<div class="panel transaction-editor"><div class="actions transaction-editor-heading" style="justify-content:space-between"><h2>Edit transaction</h2><span class="tag approved">Admin verified</span></div><p class="muted">Editing the existing transaction. Its approval status and receipt attachments will remain unchanged.</p><form id="txnEditForm"><div class="form-grid transaction-form-grid">
  <div class="field"><label>Date</label><input name="transaction_date" type="date" value="${esc(record.transaction_date||'')}" required></div>
  <div class="field"><label>Type</label><select name="transaction_type"><option ${record.transaction_type==='Expense'?'selected':''}>Expense</option><option ${record.transaction_type==='Income'?'selected':''}>Income</option></select></div>
  <div class="field"><label>Payee</label><input name="payee" value="${esc(record.payee||'')}" required></div>
  <div class="field"><label>Category</label><input name="category" value="${esc(record.category||'')}" required></div>
  <div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="0.01" step="0.01" value="${esc(record.amount??'')}" required></div>
  <div class="field"><label>Payment mode</label><select name="payment_mode">${['Cash','GPay','PhonePe','Paytm','Bank transfer','UPI','Card','Other'].map(x=>'<option '+(record.payment_mode===x?'selected':'')+'>'+x+'</option>').join('')}</select></div>
  <div class="field"><label>Event</label><select name="event_id">${eventOptions}</select></div>
  <div class="field wide"><label>Description</label><textarea name="description" rows="2">${esc(record.description||'')}</textarea></div>
  </div><div class="actions"><button class="btn gold" type="submit">Save changes</button><button class="btn soft" type="button" id="cancelTxnEdit">Cancel</button></div><div id="txnEditMsg"></div></form></div>`;
  $('#cancelTxnEdit').onclick=()=>{clear();area.innerHTML=''};
  $('#txnEditForm').onsubmit=async e=>{
   e.preventDefault();if(!isAdmin()||!verifiedCredentials){clear();area.innerHTML=msg('Admin verification expired. Start editing again.');return}
   const fd=new FormData(e.currentTarget),button=e.currentTarget.querySelector('button[type="submit"]'),msgBox=$('#txnEditMsg');
   const transaction={transaction_date:fd.get('transaction_date'),transaction_type:fd.get('transaction_type'),payee:String(fd.get('payee')||'').trim(),category:String(fd.get('category')||'').trim(),amount:Number(fd.get('amount')),payment_mode:fd.get('payment_mode'),event_id:fd.get('event_id')||null,description:fd.get('description')};
   button.disabled=true;button.textContent='Saving…';
   let result;
   try{result=await invokeAdminEdit({mode:'update',org_id:orgId,transaction_id:record.id,username:verifiedCredentials.username,password:verifiedCredentials.password,transaction})}catch(invokeError){result={error:invokeError}}
   const {data,error}=result||{};
   let serverMessage=data?.error||'';
   if(error?.context&&typeof error.context.json==='function'){try{const body=await error.context.clone().json();serverMessage=body?.error||body?.message||serverMessage}catch{try{serverMessage=await error.context.clone().text()||serverMessage}catch{}}}
   if(error||!data?.success){msgBox.innerHTML=msg(serverMessage||error?.message||'Transaction could not be updated.');button.disabled=false;button.textContent='Save changes';return}
   clear();await loadAll();render();
  };
 }
}
async function decide(id,status){if(!confirm(`${status==='approved'?'Approve':'Reject'} this transaction?`))return;const patch=status==='approved'?{status,approved_by:user.id,approved_at:new Date().toISOString()}:{status,rejected_by:user.id,rejected_at:new Date().toISOString()};const {error}=await db.from('transactions').update(patch).eq('id',id).eq('status','pending');if(error){alert(error.message);return}await loadAll();render()}
async function resetMemberCredentials(member,v,username,password,displayName){
 if(!isAdmin()||!member)return;
 const cleanUsername=String(username||'').trim().toUpperCase();
 if(!/^[A-Z0-9_-]{3,40}$/.test(cleanUsername)){alert('User ID must be 3–40 characters using letters, numbers, underscore or hyphen.');return}
 if(password && password.length<8){alert('If changing the password, enter at least 8 characters. Leave it blank to keep the current password.');return}
 const cleanDisplayName=String(displayName||'').trim();if(!cleanDisplayName||cleanDisplayName.length>80){alert('Enter a display name between 1 and 80 characters.');return}
 const usernameChanged=cleanUsername!==String(member.username||'').trim().toUpperCase();
 const displayNameChanged=cleanDisplayName!==String(member.display_name||'').trim();
 const passwordChanged=Boolean(password);
 if(!usernameChanged&&!displayNameChanged&&!passwordChanged){alert('No changes to save.');return}

 // Save the display name directly to the membership row. This avoids relying on
 // an Edge Function deployment just to rename an account.
 if(displayNameChanged){
  const {error:displayError}=await db.from('org_memberships')
   .update({display_name:cleanDisplayName})
   .eq('id',member.id).eq('org_id',orgId);
  if(displayError){alert('Could not save display name: '+displayError.message);return}
  member.display_name=cleanDisplayName;
 }

 // Login ID/password changes still require fresh admin credential verification.
 if(usernameChanged||passwordChanged){
  const adminUsername=prompt('Confirm with your admin User ID:');if(adminUsername===null)return;
  const adminPassword=prompt('Enter your admin password to authorize this change:');if(adminPassword===null)return;
  const sessionResult=await db.auth.getSession(),session=sessionResult.data?.session;
  if(!session?.access_token){alert('Your admin session expired. Sign in again.');return}
  const response=await fetch(SUPABASE_URL+'/functions/v1/admin-reset-tyaara-user',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','apikey':SUPABASE_PUBLISHABLE_KEY,'Authorization':'Bearer '+session.access_token},body:JSON.stringify({org_id:orgId,member_id:member.id,new_username:cleanUsername,new_password:password,admin_username:String(adminUsername).trim().toUpperCase(),admin_password:adminPassword})});
  let result={};try{result=await response.json()}catch{}
  if(!response.ok||!result.success){alert((displayNameChanged?'Display name saved. ':'')+(result.error||'Could not update login credentials.'));await employeePage(v);return}
 }
 alert('Account details updated successfully.'+(passwordChanged?' Password updated too.':''));await employeePage(v);
}
async function employeePage(v){
 const result=await db.from('org_memberships').select('id,user_id,username,display_name,role,active,permissions,created_at').eq('org_id',orgId).order('created_at');
 const data=result.data||[],error=result.error;
 const items=[['transactions','Transactions'],['events','Events'],['vendors','Vendors'],['workers','Workers'],['reports','Reports']];
 let html='<div class="page-head"><h1>Accounts &amp; permissions</h1><button class="btn soft" id="openAccountSettings">⚙ Account settings</button></div>';
 html+='<div class="panel account-settings-panel" id="accountSettingsPanel" hidden><h2>Account settings</h2><div class="field"><label>Select account</label><select id="settingsMemberSelect"><option value="">Choose an account</option>'+data.map(m=>'<option value="'+m.id+'">'+esc(m.display_name)+' — '+esc(m.username||'No User ID')+'</option>').join('')+'</select></div><div id="selectedAccountSettings" class="muted">Choose an account to manage its login credentials.</div></div>';
 html+='<div class="notice">Create User IDs and passwords for your team. Admin accounts receive full access. Other accounts receive only the modules and permissions selected below.</div>';
 html+='<div class="actions" style="margin:12px 0"><button class="btn gold" id="toggleCreateAccount" type="button">+ Add new user</button></div>';
 html+='<div class="panel" id="createAccountPanel" hidden><h2>Create account</h2><form id="empAdd"><div class="form-grid">';
 html+='<div class="field"><label>Account type</label><select name="account_type" id="newAccountType"><option value="employee">Employee</option><option value="worker">Worker</option><option value="vendor">Vendor</option><option value="admin">Admin — full access</option></select></div>';
 html+='<div class="field"><label>Display name</label><input name="display_name" required maxlength="80"></div>';
 html+='<div class="field"><label>User ID</label><input name="username" required minlength="3" maxlength="40" pattern="[A-Za-z0-9_-]+" autocapitalize="characters"></div>';
 html+='<div class="field"><label>Temporary password</label><input id="newAccountPassword" name="password" type="password" required minlength="8" autocomplete="new-password"><button type="button" class="btn soft" id="toggleNewPassword" style="margin-top:8px">Show password</button></div></div>';
 html+='<div id="newAccountPermissions"><h3>Module permissions</h3><div class="permission-grid"><label>Module</label><label>Access</label>';
 for(const [key,label] of items){html+='<label>'+label+'</label><select name="perm_'+key+'"><option value="none">Hidden</option><option value="view">View only</option><option value="add">View + add</option><option value="edit">View + add + edit</option><option value="full">Full access</option></select>'}
 html+='</div><div class="field"><label>Financial visibility</label><select name="financial_visibility"><option value="none">No financial details</option><option value="limited" selected>Limited</option><option value="full">Full</option></select></div></div>';
 html+='<div class="actions"><button class="btn gold" type="submit">Create account</button></div><div id="empMsg"></div></form></div>';
 html+='<div class="panel"><h2>Existing accounts</h2>';
 if(error)html+=msg(error.message);
 for(const m of data){
  html+='<div class="panel"><div class="actions"><b>'+esc(m.display_name)+'</b><span class="tag">'+esc(m.username||'No User ID')+'</span><span class="tag">'+esc(m.account_type||m.role)+'</span><span class="tag">'+(m.active?'Active':'Inactive')+'</span></div>';
  if(m.role==='admin')html+='<p class="muted">Full access to all modules and records.</p>';
  else{
   html+='<div class="permission-grid" style="margin-top:12px">';
   for(const [key,label] of items){
    const current=(m.permissions&&m.permissions[key])||'none';
    html+='<label>'+label+'</label><select data-member="'+m.id+'" data-section="'+key+'">';
    for(const [value,textLabel] of [['none','Hidden'],['view','View only'],['add','View + add'],['edit','View + add + edit'],['full','Full access']])html+='<option value="'+value+'" '+(current===value?'selected':'')+'>'+textLabel+'</option>';
    html+='</select>';
   }
   html+='</div>';
  }

  if(m.role!=='admin')html+='<div class="actions" style="margin-top:12px"><button class="btn soft" data-active="'+m.id+'" data-value="'+(!m.active)+'">'+(m.active?'Deactivate':'Activate')+'</button></div>';
  html+='</div>';
 }
 html+='</div>';v.innerHTML=html;
 const createPanel=$('#createAccountPanel'),createToggle=$('#toggleCreateAccount');createToggle.onclick=()=>{createPanel.hidden=!createPanel.hidden;createToggle.textContent=createPanel.hidden?'+ Add new user':'Close new user form'};
 const type=$('#newAccountType'),permBox=$('#newAccountPermissions');
 type.onchange=()=>{permBox.style.display=type.value==='admin'?'none':'block'};type.onchange();
 const passwordInput=$('#newAccountPassword'),passwordToggle=$('#toggleNewPassword');passwordToggle.onclick=()=>{const showing=passwordInput.type==='text';passwordInput.type=showing?'password':'text';passwordToggle.textContent=showing?'Show password':'Hide password'};
 $('#empAdd').onsubmit=async e=>{
  e.preventDefault();const fd=new FormData(e.target),accountType=String(fd.get('account_type')),permissions={};
  for(const [key] of items)permissions[key]=accountType==='admin'?'full':String(fd.get('perm_'+key)||'none');
  permissions.financial_visibility=accountType==='admin'?'full':String(fd.get('financial_visibility')||'none');
  const button=e.target.querySelector('button[type="submit"]');button.disabled=true;button.textContent='Creating…';
  try{
   let sessionResult=await db.auth.getSession();
   let activeSession=sessionResult.data?.session||null;
   const needsRefresh=!activeSession?.access_token||!activeSession.expires_at||activeSession.expires_at*1000<Date.now()+90000;
   if(needsRefresh){
    const refreshed=await db.auth.refreshSession();
    if(refreshed.error||!refreshed.data?.session)throw new Error('Your TYAARA admin session could not be refreshed. Sign out and sign in again, then retry.');
    activeSession=refreshed.data.session;
   }
   const accessToken=activeSession.access_token;
   const {data:created,error:createError}=await db.functions.invoke('create-tyaara-user',{headers:{Authorization:'Bearer '+accessToken},body:{org_id:orgId,username:String(fd.get('username')).trim().toUpperCase(),password:String(fd.get('password')),display_name:String(fd.get('display_name')).trim(),account_type:accountType,permissions}});
   if(createError)throw createError;if(created&&created.error)throw new Error(created.error);
   alert('Account created. Share the User ID and password securely.');await employeePage(v);
  }catch(err){
   let detail=err?.message||'Account creation failed.';
   if(err?.context&&typeof err.context.json==='function'){
    try{const payload=await err.context.json();if(payload?.error)detail=payload.error;else detail=JSON.stringify(payload)}catch(_){}
   }
   $('#empMsg').innerHTML=msg(detail);
   button.disabled=false;button.textContent='Create account';
  }
 };
 v.querySelectorAll('[data-section]').forEach(select=>select.onchange=async()=>{
  const member=data.find(m=>m.id===select.dataset.member);if(!member)return;
  const permissions={...(member.permissions||{}),[select.dataset.section]:select.value};
  const {error:updateError}=await db.from('org_memberships').update({permissions}).eq('id',member.id);
  if(updateError)alert(updateError.message);else member.permissions=permissions;
 });
 const settingsPanel=$('#accountSettingsPanel'),settingsSelect=$('#settingsMemberSelect'),settingsContent=$('#selectedAccountSettings');
 $('#openAccountSettings').onclick=()=>{settingsPanel.hidden=!settingsPanel.hidden};
 settingsSelect.onchange=()=>{const member=data.find(m=>m.id===settingsSelect.value);if(!member){settingsContent.textContent='Choose an account to manage its login credentials.';return}
 settingsContent.innerHTML='<div class="field"><label>Display name (shown in Existing accounts)</label><input id="settingsNewDisplayName" maxlength="80" value="'+esc(member.display_name||'')+'"></div><div class="account-credential-row"><span class="muted">Current User ID</span><strong>'+esc(member.username||'Not set')+'</strong></div><div class="field"><label>New User ID</label><input id="settingsNewLoginId" value="'+esc(member.username||'')+'" autocomplete="off"></div><div class="field"><label>New password (optional)</label><div class="password-reveal-row"><input id="settingsNewLoginPassword" type="password" minlength="8" placeholder="Leave blank to keep current password"><button class="btn soft" type="button" id="settingsShowPassword">Show</button></div><small class="muted">The existing password cannot be displayed. Leave this blank to keep the current password, or enter at least 8 characters to change it.</small></div><button class="btn gold" type="button" id="settingsSaveCredentials">Save User ID / Password</button>';
 $('#settingsShowPassword').onclick=()=>{const input=$('#settingsNewLoginPassword');input.type=input.type==='password'?'text':'password';$('#settingsShowPassword').textContent=input.type==='password'?'Show':'Hide'};
 $('#settingsSaveCredentials').onclick=()=>resetMemberCredentials(member,v,$('#settingsNewLoginId').value,$('#settingsNewLoginPassword').value,$('#settingsNewDisplayName').value);
 };
 v.querySelectorAll('[data-active]').forEach(button=>button.onclick=async()=>{
  const {error:updateError}=await db.from('org_memberships').update({active:button.dataset.value==='true'}).eq('id',button.dataset.active);
  if(updateError)alert(updateError.message);else await employeePage(v);
 });
}

async function whatsappReportsPage(v){
 if(!isAdmin()){v.innerHTML=msg('Only organization admins can manage WhatsApp recipients.');return}
 const {data,error}=await db.from('whatsapp_report_recipients').select('*').eq('org_id',orgId).order('created_at',{ascending:false});
 const recipients=data||[];
 v.innerHTML=`<div class="page-head"><h1>WhatsApp reports</h1><button class="btn gold" id="addWaRecipient">+ Add recipient</button></div>
 <div class="notice"><b>Manual WhatsApp sending:</b> TYAARA creates the PDF and opens the iPhone share window with the PDF already attached. Choose WhatsApp Business, select the saved recipient and tap Send. You do not need to find or attach the PDF yourself.</div>
 <div id="waForm"></div><div id="waApiMsg"></div><div class="panel"><h2>Recipients</h2>${error?msg(error.message):''}
 ${recipients.length?recipients.map(r=>`<div class="panel wa-recipient-card"><div class="wa-recipient-head"><div><b>${esc(r.recipient_name)}</b><div class="muted">${esc(r.phone_number)} · ${esc(r.report_frequency)} · ${esc(r.send_time||'20:00')}</div></div><div class="wa-recipient-tools"><span class="tag ${r.is_enabled?'approved':'pending'}">${r.is_enabled?'Enabled':'Disabled'}</span></div></div>
 <div class="actions wa-recipient-actions"><button class="btn gold" data-wa-pdf="${r.id}">Create PDF & Share (PDF attached)</button><button class="btn soft" data-wa-send="${r.id}">Prepare text report</button><span class="wa-edit-delete"><button class="btn soft" data-wa-edit="${r.id}">Edit</button><button class="btn danger" data-wa-delete="${r.id}">Delete</button></span></div></div>`).join(''):'<div class="empty">No WhatsApp recipients added yet.</div>'}</div>
 <div class="panel"><h2>Reminder settings — manual send only</h2><p class="muted">The time and frequency are saved as preferences only. They do not trigger a WhatsApp message, notification, or background task. Tap Create PDF & Share; the generated PDF is already attached to the iPhone share window. Choose WhatsApp Business and confirm sending.</p></div>`;
 $('#addWaRecipient').onclick=()=>waRecipientForm();
  v.querySelectorAll('[data-wa-send]').forEach(b=>b.onclick=()=>{const r=recipients.find(x=>x.id===b.dataset.waSend);if(r)openWhatsAppReport(r)});
 v.querySelectorAll('[data-wa-pdf]').forEach(b=>b.onclick=()=>{const r=recipients.find(x=>x.id===b.dataset.waPdf);if(r)openRecipientPdf(r)});
 v.querySelectorAll('[data-wa-edit]').forEach(b=>b.onclick=()=>{const r=recipients.find(x=>x.id===b.dataset.waEdit);if(r)waRecipientForm(r)});
 v.querySelectorAll('[data-wa-delete]').forEach(b=>b.onclick=async()=>{const r=recipients.find(x=>x.id===b.dataset.waDelete);if(!r||!confirm('Delete recipient '+r.recipient_name+'?'))return;const {error}=await db.from('whatsapp_report_recipients').delete().eq('id',r.id).eq('org_id',orgId);if(error)alert(error.message);else whatsappReportsPage(v)});
}
function waRecipientForm(r=null){
 const area=$('#waForm');
 area.innerHTML=`<div class="panel"><h2>${r?'Edit':'Add'} WhatsApp recipient</h2><form id="waRecipientForm"><div class="form-grid">
 <div class="field"><label>Recipient name</label><input name="recipient_name" required value="${esc(r?.recipient_name||'')}"></div>
 <div class="field"><label>WhatsApp number (country code + number)</label><input name="phone_number" type="tel" required placeholder="919876543210" value="${esc(r?.phone_number||'')}"></div>
  <div class="field"><label>Report frequency</label><select name="report_frequency"><option value="daily" ${r?.report_frequency==='daily'?'selected':''}>Daily</option><option value="weekly" ${r?.report_frequency==='weekly'?'selected':''}>Weekly</option><option value="monthly" ${r?.report_frequency==='monthly'?'selected':''}>Monthly</option></select></div>
 <div class="field"><label>Reminder time only (India — does not send automatically)</label><input name="send_time" type="time" value="${esc((r?.send_time||'20:00:00').slice(0,5))}"></div>
 <div class="field"><label>Report type</label><select name="report_type"><option value="summary">Financial summary</option><option value="transactions">Recent transactions</option></select></div>
 <div class="field"><label>Status</label><select name="is_enabled"><option value="true" ${r?.is_enabled!==false?'selected':''}>Enabled</option><option value="false" ${r?.is_enabled===false?'selected':''}>Disabled</option></select></div>
 </div><div class="actions"><button class="btn gold">Save recipient</button><button class="btn soft" type="button" id="waCancel">Cancel</button></div><div id="waMsg"></div></form></div>`;
 $('#waCancel').onclick=()=>area.innerHTML='';
 $('#waRecipientForm').onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.target);let phone=String(fd.get('phone_number')||'').replace(/\D/g,'');if(/^\d{10}$/.test(phone))phone='91'+phone;if(!/^\d{12,15}$/.test(phone)){$('#waMsg').innerHTML=msg('Enter a valid WhatsApp number. For India, enter your 10-digit mobile number; TYAARA will add +91 automatically.');return}
 const result=r?await db.from('whatsapp_report_recipients').update(payload).eq('id',r.id).eq('org_id',orgId):await db.from('whatsapp_report_recipients').insert({...payload,created_by:user.id});
 if(result.error){$('#waMsg').innerHTML=msg(result.error.message);return}whatsappReportsPage($('#view'));
 };
}
function openWhatsAppReport(r){
 if(!r.is_enabled){alert('This recipient is disabled. Enable it before preparing a report.');return}
 const approved=rows.transactions.filter(t=>t.status==='approved');
 const income=approved.filter(t=>t.transaction_type==='Income').reduce((a,t)=>a+Number(t.amount||0),0);
 const expense=approved.filter(t=>t.transaction_type==='Expense').reduce((a,t)=>a+Number(t.amount||0),0);
 const pending=rows.transactions.filter(t=>t.status==='pending').reduce((a,t)=>a+Number(t.amount||0),0);
 const recent=rows.transactions.slice(0,8).map(t=>`• ${t.transaction_date||''} | ${t.transaction_type||''} | ${t.payee||''} | ${money(t.amount)} | ${t.status||''}`).join('\\n');
 const type=(r.report_types||['summary'])[0];
 const message=type==='transactions'
 ? `TYAARA — Recent Transactions\\nOrganization report\\n\\n${recent||'No transactions found.'}\\n\\nPending total: ${money(pending)}`
 : `TYAARA — Financial Summary\\nDate: ${new Date().toLocaleDateString('en-IN')}\\n\\nApproved income: ${money(income)}\\nApproved expenses: ${money(expense)}\\nNet: ${money(income-expense)}\\nPending transactions: ${rows.transactions.filter(t=>t.status==='pending').length}\\nPending amount: ${money(pending)}\\n\\nRecent transactions:\\n${recent||'No transactions found.'}\\n\\nGenerated by TYAARA.`;
 const url='https://wa.me/'+r.phone_number+'?text='+encodeURIComponent(message);
 window.open(url,'_blank','noopener');
}


 function openRecipientPdf(recipient){if(!recipient?.is_enabled){alert('This recipient is disabled. Enable it before sharing a report.');return}return generateFinancialPDF('share',recipient)}
async function startWhatsAppPdfFlow(){
 const box=$('#pdfMsg');
 if(!isAdmin()){if(box)box.innerHTML=msg('Only an admin can use saved WhatsApp recipients.');return}
 if(box)box.innerHTML=msg('Loading saved recipients and preparing your PDF…','success');
 try{
  const {data,error}=await db.from('whatsapp_report_recipients').select('*').eq('org_id',orgId).eq('is_enabled',true).order('created_at',{ascending:false});
  if(error)throw error;
  const recipients=data||[];
  if(!recipients.length){if(box)box.innerHTML=msg('No enabled WhatsApp recipients found. Add or enable a recipient in WhatsApp Reports.');return}
  await generateFinancialPDF('prepareWhatsApp',recipients);
 }catch(err){if(box)box.innerHTML=msg(err.message||'Could not prepare WhatsApp PDF.')}
}
async function sharePreparedWhatsAppPdf(recipient){
 const file=pendingWhatsAppPdfFile;const box=$('#pdfMsg');
 if(!file){if(box)box.innerHTML=msg('Please prepare the PDF again.');return}
 if(!navigator.share||!navigator.canShare||!navigator.canShare({files:[file]})){
  if(box)box.innerHTML=msg('This browser cannot share PDF files directly. Open TYAARA in Safari and try again.');
  return;
 }
 try{
  const sharing=navigator.share({files:[file]});
  if(box)box.innerHTML=msg('Choose WhatsApp in the iPhone share sheet, then choose '+recipient.recipient_name+' and send the PDF.','success');
  await sharing;
 }catch(err){
  if(box&&err.name!=='AbortError')box.innerHTML=msg('iPhone could not open the PDF share sheet: '+(err.message||'Please try again.'));
  else if(box)box.innerHTML=msg('Sharing cancelled. The PDF was not sent.');
 }
}
async function generateFinancialPDF(mode='share',recipient=null,chatWindow=null){
 const todayLocal=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
 const allDatesReport=mode==='prepareWhatsApp'||(mode==='share'&&!!recipient);
 const from=$('#pdfFrom')?.value||(new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString().slice(0,10)),to=$('#pdfTo')?.value||todayLocal;
 const msgBox=$('#pdfMsg')||$('#waApiMsg')||document.createElement('div'),button=$('#makePdf');
 if(!allDatesReport&&(!from||!to||from>to)){msgBox.innerHTML=msg('Choose a valid date range.');return}
 if(button){button.disabled=true;button.textContent='Preparing PDF…'}msgBox.innerHTML='';
 try{
  if(!window.jspdf?.jsPDF){
   await new Promise((resolve,reject)=>{const urls=['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.2/jspdf.umd.min.js','https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'];let i=0;const load=()=>{if(i>=urls.length){reject(new Error('PDF library could not load. Check internet access and reload TYAARA.'));return}const s=document.createElement('script');s.src=urls[i++];s.onload=()=>window.jspdf?.jsPDF?resolve():load();s.onerror=load;document.head.appendChild(s)};load()});
  }
  const {jsPDF}=window.jspdf,doc=new jsPDF({unit:'mm',format:'a4'});
  // Fetch current organisation transactions at PDF time; cached dashboard rows may be stale.
  if(!orgId)throw new Error('Your TYAARA organisation session is missing. Sign out and sign in again.');
  const {data:latestTransactions,error:transactionFetchError}=await db.from('transactions')
   .select('*').eq('org_id',orgId).order('transaction_date',{ascending:false});
  if(transactionFetchError)throw new Error('Could not load transactions for the PDF: '+transactionFetchError.message);
  rows.transactions=Array.isArray(latestTransactions)?latestTransactions:[];
  // WhatsApp recipient reports include the complete transaction history.
  const selected=allDatesReport?rows.transactions.slice():rows.transactions.filter(t=>{
   const transactionDay=String(t.transaction_date||'').slice(0,10);
   return transactionDay>=from&&transactionDay<=to;
  });
  const approved=selected.filter(t=>String(t.status||'').toLowerCase()==='approved');
  const income=approved.filter(t=>String(t.transaction_type||'').toLowerCase()==='income').reduce((s,t)=>s+Number(t.amount||0),0);
  const expense=approved.filter(t=>String(t.transaction_type||'').toLowerCase()==='expense').reduce((s,t)=>s+Number(t.amount||0),0);
  const pending=selected.filter(t=>String(t.status||'').toLowerCase()==='pending');
  // Worker fund reconciliation for the selected reporting period.
  const [{data:periodAssignments,error:assignmentError},{data:workerRecords,error:workerError}]=await Promise.all([
   allDatesReport
    ?db.from('fund_assignments').select('worker_id,assignee_type,assignment_date,amount').eq('org_id',orgId).eq('assignee_type','worker')
    :db.from('fund_assignments').select('worker_id,assignee_type,assignment_date,amount').eq('org_id',orgId).eq('assignee_type','worker').gte('assignment_date',from).lte('assignment_date',to),
   db.from('workers').select('id,name').eq('org_id',orgId)
  ]);
  if(assignmentError)throw new Error('Could not load worker fund assignments for the PDF: '+assignmentError.message);
  if(workerError)throw new Error('Could not load worker names for the PDF: '+workerError.message);
  const workerNameById=new Map((workerRecords||[]).map(w=>[w.id,w.name||'Unnamed worker']));
  const workerTotals=new Map();
  const getWorkerTotal=id=>{if(!workerTotals.has(id))workerTotals.set(id,{name:workerNameById.get(id)||'Worker record unavailable',assigned:0,spent:0,pending:0});return workerTotals.get(id)};
  for(const a of (periodAssignments||[])){if(a.worker_id)getWorkerTotal(a.worker_id).assigned+=Number(a.amount||0)}
  for(const t of selected){
   if(!t.worker_id||String(t.transaction_type||'').toLowerCase()!=='expense')continue;
   const w=getWorkerTotal(t.worker_id),amount=Number(t.amount||0),status=String(t.status||'').toLowerCase();
   if(status==='approved')w.spent+=amount;else if(status==='pending')w.pending+=amount;
  }
  const workerSummary=[...workerTotals.values()].sort((a,b)=>a.name.localeCompare(b.name));
  const totalWorkerAssigned=workerSummary.reduce((n,w)=>n+w.assigned,0);
  const totalWorkerSpent=workerSummary.reduce((n,w)=>n+w.spent,0);
  const fmt=n=>'INR '+Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  doc.setFont('helvetica','bold');doc.setFontSize(20);doc.text('TYAARA',15,20);
  doc.setFontSize(14);doc.text('Financial Summary',15,30);
  doc.setFont('helvetica','normal');doc.setFontSize(10);
  doc.text('Period: '+(allDatesReport?'All dates':from+' to '+to),15,39);
  doc.text('Generated: '+new Date().toLocaleString('en-IN'),15,45);
  doc.setFont('helvetica','bold');doc.text('Approved income: '+fmt(income),15,58);
  doc.text('Approved expenses: '+fmt(expense),15,65);
  doc.text('Net balance: '+fmt(income-expense),15,72);
  doc.text('Pending transactions: '+pending.length,15,79);
  doc.text('Pending amount: '+fmt(pending.reduce((s,t)=>s+Number(t.amount||0),0)),15,86);
  let y=100;doc.setFont('helvetica','bold');doc.setFontSize(12);doc.text('Worker fund summary ('+(allDatesReport?'all dates':'selected period')+')',15,y);y+=8;
  doc.setFontSize(8);const workerCols=[15,75,115,155];['Worker','Assigned','Spent (approved)','Balance'].forEach((h,i)=>doc.text(h,workerCols[i],y));y+=5;doc.setFont('helvetica','normal');
  if(!workerSummary.length){doc.text('No worker assignments or linked worker expenses in this date range.',15,y);y+=7;}
  else{
   for(const w of workerSummary){
    if(y>278){doc.addPage();y=18;doc.setFont('helvetica','bold');['Worker','Assigned','Spent (approved)','Balance'].forEach((h,i)=>doc.text(h,workerCols[i],y));y+=5;doc.setFont('helvetica','normal')}
    doc.text(doc.splitTextToSize(String(w.name),55)[0],workerCols[0],y);
    doc.text(fmt(w.assigned),workerCols[1],y);doc.text(fmt(w.spent),workerCols[2],y);doc.text(fmt(w.assigned-w.spent),workerCols[3],y);y+=6;
    if(w.pending>0){doc.setFontSize(7);doc.text('Pending expenses: '+fmt(w.pending),workerCols[0]+3,y);doc.setFontSize(8);y+=5;}
   }
   if(y>278){doc.addPage();y=18}
   doc.setFont('helvetica','bold');doc.text('TOTAL',workerCols[0],y);doc.text(fmt(totalWorkerAssigned),workerCols[1],y);doc.text(fmt(totalWorkerSpent),workerCols[2],y);doc.text(fmt(totalWorkerAssigned-totalWorkerSpent),workerCols[3],y);y+=12;
  }
  if(y>265){doc.addPage();y=18}
  doc.setFont('helvetica','bold');doc.setFontSize(12);doc.text('Transactions',15,y);y+=8;
  doc.setFontSize(7);const cols=[12,30,48,72,98,126,153,178];const transactionHeaders=['Date','Type','Payee','Worker','Category','Amount','Status',''];
  transactionHeaders.slice(0,7).forEach((h,i)=>doc.text(h,cols[i],y));
  y+=5;doc.setFont('helvetica','normal');
  for(const t of selected){
   if(y>280){doc.addPage();y=18;doc.setFont('helvetica','bold');transactionHeaders.slice(0,7).forEach((h,i)=>doc.text(h,cols[i],y));y+=5;doc.setFont('helvetica','normal')}
   const payee=doc.splitTextToSize(String(t.payee||'—'),17)[0],worker=doc.splitTextToSize(t.worker_id?(workerNameById.get(t.worker_id)||'Unknown worker'):'—',22)[0],category=doc.splitTextToSize(String(t.category||'—'),22)[0];
   [String(t.transaction_date||'').slice(0,10),String(t.transaction_type||''),payee,worker,category,fmt(t.amount),String(t.status||'')].forEach((value,i)=>doc.text(value,cols[i],y));
   y+=6;
  }
  if(!selected.length)doc.text(allDatesReport?'No transactions found.':'No transactions found in this date range.',15,y);
  const pages=doc.internal.getNumberOfPages();for(let p=1;p<=pages;p++){doc.setPage(p);doc.setFontSize(8);doc.text('TYAARA | Confidential financial report',15,290);doc.text('Page '+p+' of '+pages,180,290,{align:'right'})}
  const filename=allDatesReport?'TYAARA-Financial-Report-All-Dates.pdf':'TYAARA-Financial-Report-'+from+'-to-'+to+'.pdf';
  const blob=doc.output('blob');
  const file=new File([blob],filename,{type:'application/pdf'});
  if(mode==='prepareWhatsApp'&&Array.isArray(recipient)){
    pendingWhatsAppPdfFile=file;
    msgBox.innerHTML='<div class="notice"><b>PDF is ready.</b> Tap the saved recipient below to open the iPhone sharing window with the PDF attached.</div><div class="actions">'+recipient.map(r=>'<button type="button" class="btn gold" data-share-prepared-pdf="'+esc(r.id)+'">Share PDF — '+esc(r.recipient_name)+' · '+esc(r.phone_number)+'</button>').join('')+'</div>';
    msgBox.querySelectorAll('[data-share-prepared-pdf]').forEach(b=>b.onclick=()=>{const r=recipient.find(x=>x.id===b.dataset.sharePreparedPdf);if(r)sharePreparedWhatsAppPdf(r)});
    return;
   }
   if(mode==='share'&&navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
   try{const shareText=recipient?('TYAARA financial report for '+recipient.recipient_name+' ('+recipient.phone_number+'). Period: '+(allDatesReport?'All dates':from+' to '+to)+'. The PDF report is attached to this share.'):'TYAARA financial report. Period: '+from+' to '+to+'.';await navigator.share({files:[file],title:'TYAARA Financial Report',text:shareText});msgBox.innerHTML=msg('PDF prepared and shared. In the iPhone share sheet, choose WhatsApp, select the recipient, and tap Send. Or choose Save to Files.','success');}
   catch(shareError){if(shareError.name==='AbortError'){msgBox.innerHTML=msg('Sharing cancelled. Your PDF was not sent. Tap Create PDF & Share to try again.','success');}else{const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);msgBox.innerHTML=msg('The share sheet was unavailable, so the PDF was downloaded. Open it from Files and use Share to send it.','success');}}
  }else{
   const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
   msgBox.innerHTML=msg('PDF downloaded. On iPhone, open the downloaded PDF, tap Share, then choose Save to Files or WhatsApp.','success');
  }
 }catch(err){msgBox.innerHTML=msg(err.message||'PDF generation failed.');}
 finally{if(button){button.disabled=false;button.textContent='Create PDF & Share'}}
}

function exportCsv(){const fields=['transaction_date','transaction_type','payee','category','amount','payment_mode','description','status'];const lines=[fields.join(','),...rows.transactions.map(r=>fields.map(k=>'"'+String(r[k]??'').replace(/"/g,'""')+'"').join(','))];const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv'}));a.download='tyaara-transactions.csv';a.click();URL.revokeObjectURL(a.href)}
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js?v=123',{updateViaCache:'none'}).catch(()=>{}));
try{if('scrollRestoration'in history)history.scrollRestoration='manual'}catch(_){}
window.addEventListener('pageshow',()=>{if(window.scrollY>0)window.scrollTo(0,0)});
boot();


/* v116 iOS Safari pull-down guard: prevent only top-edge downward rubber-band.
   Normal vertical page scrolling and all taps remain enabled. */
(function installTyaaraTopEdgeGuard(){
 if(window.__tyaaraTopEdgeGuardInstalled)return;
 window.__tyaaraTopEdgeGuardInstalled=true;
 var startY=0;
 document.addEventListener('touchstart',function(event){
   if(event.touches&&event.touches.length===1)startY=event.touches[0].clientY;
 },{passive:true,capture:true});
 document.addEventListener('touchmove',function(event){
   if(!event.touches||event.touches.length!==1)return;
   var currentY=event.touches[0].clientY;
   var movingDown=currentY>startY;
   var rootAtTop=(window.scrollY<=0)&&
     ((document.scrollingElement&&document.scrollingElement.scrollTop<=0)||
      (document.documentElement.scrollTop<=0));
   if(movingDown&&rootAtTop)event.preventDefault();
   startY=currentY;
 },{passive:false,capture:true});
})();
