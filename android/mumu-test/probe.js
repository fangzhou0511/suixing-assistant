// Return only dimensions, predefined status flags and safe selector names. Never return user text.
(()=>{
  const query=x=>document.querySelector(x), flags={}, controls={};
  const text=document.body?.innerText||'',marker='__SYNTHETIC_MARKER__';
  const expected=marker?'ReplyOnlyWith_'+marker:'AssistantSmokeTest';
  for(const [id,selector] of Object.entries({
    pair:'#pair-form [type=submit]',usb:'[data-action=usb]',url:'#pair-url',code:'#pair-code',
    help:'[data-action=pair-help]',diagnose:'[data-action=diagnose]',dialog:'#dialog',close:'#dialog [data-action=close]',recheck:'#dialog [data-action=check-connection]',
    prompt:'#prompt',send:'#send',device:'#nav [data-action=device]',tasks:'#nav [data-action=tasks]',
    unpair:'[data-action=unpair]',purge:'#unpair-purge',confirm:'#dialog [data-action=confirm]',main:'#main',
    termNew:"[data-action=vp-term-new]",
    termSave:"[data-action=vp-term-save]",
    termFrom:"#vp-from",
    termTo:"#vp-to",
    commandNew:"[data-action=vp-command-new]",
    commandSave:"[data-action=vp-command-save]",
    phrase:"#vp-phrase",
    body:"#vp-body",
    applyVoice:"[data-action=vp-apply]",
    longInput:"#vp-words",
    termOne:"[data-action=vp-term-edit]",
    cmdOne:"[data-action=vp-command-edit]",
    themes:"[data-action=sp-theme]",
    dark:"[data-action=sp-mode][data-key=dark]",
    light:"[data-action=sp-mode][data-key=light]",
    arrange:"[data-action=sp-arrange]",
    calendar:"[data-action=sp-toggle][data-key=calendar]",
    saveLayout:"[data-action=sp-save]",
    upEmail:"[data-action=sp-up][data-key=email]",
    officeTab:'#nav [data-action=office]',
    savedTasks:"[data-action=lib-history]",
    archived:"[data-action=lib-task]",
    filesHome:"[data-action=lib-open]",
    firstFile:"[data-action=lib-file][data-key=\"0\"]",
    seePDF:"[data-action=lib-preview]",
    pdfForward:"[data-action=lib-page][data-key=\"1\"]",
    pdfBack:"[data-action=lib-page][data-key=\"0\"]",
    pdfQuit:"[data-action=lib-close-preview]",
    clearFile:"[data-action=lib-remove]",
    security:"[data-action=safe-lock]",
    lockHint:".safe-hint",
    lockButton:"[data-action=safe-lock-set]",
    scopes:"[data-action=safe-permissions]",
    scope:"[data-action=safe-scope]",
    audits:"[data-action=safe-audit]",
    auditItem:".safe-audit .entry",
    health:"[data-action=safe-health]",
    healthDetails:".safe-checks",
    shelf:"[data-action=ds-open]",
    dsNew:"[data-action=ds-new]",
    dsLoad:"[data-action=ds-load]",
    dsFresh:"[data-action=ds-new-share]",
    dsAppend:"[data-action=ds-append]",
    organize:"[data-action=c5-edit]",
    rename:"#c5-title",
    pin:"#c5-pin",
    star:"#c5-star",
    markChat:"[data-action=c5-save]",
    collection:"[data-action=c5-shelf][data-key=star]",
    extra:"[data-action=c5-attach]",
    savedChat:"#dialog [data-action=task]",
    chooseP:"[data-action=project]",
    selectFolder:"#dialog [data-action=project-id][data-key=folder]",
    browse:"[data-action=f5-start]",
    firstEntry:"[data-action=f5-item][data-key=\"0\"]",
    useSelection:"[data-action=f5-use]",
    useStats:"[data-action=f5-usage]",
    accept:"[data-action=accept]",
    timeout:"[data-action=fl-limit]",
    longJob:"[data-action=fl-time][data-key=\"30\"]",
    stopJob:"[data-action=stop]",
    recoverJob:"[data-action=fl-recover]",
    readOut:"[data-action=tk-read]",
    playAudio:"[data-action=tk-play]",
    pcMic:"[data-action=tk-pc]",
    pcReady:"[data-action=tk-record]",
    pcRetry:"[data-action=tk-restart]",
    fmt:"#format",
    ofTools:"[data-action=of-tools]",
    chooseWord:"[data-action=of-choose][data-key=docx]",
    scanLocal:"[data-action=of-choose][data-key=scan]",
    reviewChecks:".of-check summary",
    openDoc:"[data-action=lib-output]",
    converted:".lib-text",
    verHistory:"[data-action=f5-versions]",
    fullscreen:"[data-action=d5-full]",
    design:"[data-action=d5-edit]",
    simple:"[data-action=d5-mode][data-key=simple]",
    large:"[data-action=d5-size][data-key=large]",
    see:"[data-action=d5-see]",
    moveRecent:"[data-action=d5-up][data-key=recent]",
    personal:"[data-action=a5-prefs]",clearPref:"[data-action=a5-clear]",
    addPref:"[data-action=a5-tag]",
    savePref:"[data-action=a5-save]",
    backup:"[data-action=bx-open]",
    bxExport:"[data-action=bx-export]",
    bxImport:"[data-action=bx-import]",
    bxApply:"[data-action=bx-apply]",
    mailDesk:"[data-action=a5-mail]",
    mailWrite:"#dialog [data-action=quick][data-key=email]",
    plans:"#main [data-action=a5-auto]",refreshPlans:"#dialog [data-action=a5-auto]",
    newPlan:"[data-action=a5-new]",
    planName:"#a5-name",
    planOne:"#a5-first",
    planTwo:"#a5-step-2",
    nextStep:"[data-action=a5-step]",
    daily:"#a5-daily",
    reviewPlan:"[data-action=a5-review]",
    createPlan:"[data-action=a5-create]",
    deletePlan:"[data-action=a5-remove]",
    holdPlan:"[data-action=a5-pause]",
    privacy:'[data-action=privacy]',
    watch:'[data-action=watch-config]',fast:'[data-action=watch-set][data-key=fast]',smart:'[data-action=watch-set][data-key=smart]',
    answer:'#answer',respond:'[data-action=answer]',follow:'#follow',followSend:'#follow-form .send',
    draftHome:'[data-action=home]',back:'[data-action=back]',reload:'[data-action=reload]',historyCard:'.past-turn',stream:'.partial-reply',
    stage:'.process-track',earlier:'[data-action=earlier]',taskRow:'[data-action=task]',
    terms:'[data-action=vp-terms]',commands:'[data-action=vp-commands]',voiceLong:'[data-action=vp-open]',
    prefs:'[data-action=voice-config]',offline:'#voice-offline',savePrefs:'[data-action=voice-save]'
  })){
    const el=query(selector);
    if(!el)continue;
    const r=el.getBoundingClientRect();
    if(r.width>0&&r.height>0)controls[id]=[r.left+r.width/2,r.top+r.height/2,!el.disabled];
  }
  flags.purgeOn=!!query('#unpair-purge')?.checked;
  flags.steerFailed=!query('#toast')?.hidden&&!!query('#toast')?.textContent.includes('追加要求未送达');
  flags.numbers=typeof Talk5!=='undefined'&&Object.entries({'一百二十五页':'125页','二百三十人':'230人','三五人参加':'三五人参加','改七八页':'改七八页'}).every(([a,b])=>Talk5.normalized(a)===b);
  flags.expanded=query('#prompt')?.value==='MyCustomJob';
  flags.dark=document.documentElement.dataset.appearance==='dark'; flags.moved=!!query('.quick button[data-key=calendar]')&&query('.quick button')?.dataset.key==='email';
  flags.pdfReady=(query('.lib-canvas img')?.naturalWidth||0)>0; flags.finalPDF=text.includes('2 / 2');
  flags.verifiedVersion=!!query('.safe-checks')&&text.includes('手机和电脑上的安装包版本一致');
  flags.numScopes=query('.safe-scopes')?.querySelectorAll('[role=switch]').length||0;
  flags.keepDraft=query('#prompt')?.value==='KeepMyDraft';flags.keepVoice=query('#vp-words')?.value==='MyDictation';
  flags.chatSaved=text.includes('MyNotes')&&!!query('.c5-star')&&!!query('.c5-pin');flags.named=query('#dialog')?.innerText.includes('MyNotes');
  flags.fileLoaded=query('#f5-items')?.innerText.includes('Notes.txt');flags.selectDone=query('[data-action=f5-start]')?.innerText.includes('Notes.txt');flags.stats=!!query('#dialog')&&/本周/.test(query('#dialog').innerText);flags.approveNotes=!!query('.approval')?.innerText.includes('Notes.txt');
  flags.longLimit=text.includes('30 分钟');flags.adaptive=text.includes('12–45 秒');
  flags.readyPC=!!query('#tk-status')?.innerText.includes('电脑已就绪');flags.pptFormat=query('#format')?.value==='pptx';
  flags.wordChosen=query('#format')?.value==='docx';flags.checked=!!query('details.of-check[open] p');flags.previewValid=!!query('.lib-text')?.innerText.includes('演示结果');
  flags.fullvoice=!!query('.immersive #vp-words'); flags.uncluttered=!!query('.d5-home.large [data-card=quick][hidden]')&&!!query('[data-card=recent]:not([hidden])');
  flags.backupSaved=!!query('.bx-settings')?.innerText.includes('5 字');flags.clock=!!query('#a5-clock:not([hidden])');flags.checkedPlan=!!query('#a5-check')?.innerText.includes('共计最多 2 步')&&!!query('#a5-check')?.innerText.includes('用简体中文');flags.ended=!!query('#a5-plans')?.innerText.includes('已结束');
  flags.fast=text.includes("实时跟进");
  flags.approval=text.includes("核对格式");
  flags.usb=query('#pair-url')?.value==='http://127.0.0.1:43127';
  flags.network=/系统 VPN/.test(text)&&!!query('#dialog .diagnosis')&&!text.includes('请手动检查');
  flags.homeNetwork=text.includes('Tailscale')&&text.includes('流量');
  flags.blankCode=query('#pair-code')?.value==='';
  flags.validCode=/^\d{8}$/.test(query('#pair-code')?.value||'');
  flags.demo=text.includes('演示模式');
  flags.online=text.includes('电脑已连接');
  flags.blank=query('#prompt')?.value==='';
  flags.pose=query('#prompt')?.value===expected;
  flags.answerMatch=!!marker&&query('.answer .long')?.innerText?.trim()===marker;
  flags.preferOffline=!!query('#voice-offline')?.checked;
  flags.offlineSaved=query('[data-action=voice-config]')?.innerText?.includes('优先离线');
  flags.private=query('[data-action=privacy]')?.getAttribute('aria-checked')==='true';
  flags.demoResult=text.includes('未调用模型');
  flags.result=!!query('.answer');
  flags.list=!!query('#main.tasks [data-action=task]');
  flags.history=text.includes(expected);
  flags.confirm=text.includes('解除本机配对');
  flags.offline=text.includes('仅清除本机');
  flags.error=!!query('#pair-error:not([hidden])');
  flags.share=query('#prompt')?.value==='SharedViaAndroid';
  return {width:innerWidth,height:innerHeight,controls,flags};
})()
