// Test-only in-process measurement for the isolated demo server. Never forward headers or payloads.
import {subscribe} from 'node:diagnostics_channel';
subscribe('http.server.request.start',({request})=>{
  if(!process.send)return;
  const name=request.url==='/v1/tasks?summary=1'?'summary':
    /^\/v1\/tasks\/[a-z0-9_-]+\?after=\d+$/i.test(request.url)?'delta':'other';
  process.send(name);
});
