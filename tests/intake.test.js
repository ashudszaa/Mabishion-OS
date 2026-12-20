import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const token = readFileSync('.dev.vars','utf8').match(/^FOUNDER_TOKEN=(.+)$/m)[1]
const url='http://127.0.0.1:8794/api/v1/'
const headers={Authorization:'Bearer '+token}
const get=async path=>(await fetch(url+path,{headers})).json()
const key=crypto.randomUUID()
const post=(data,k=key)=>fetch(url+'intake-items',{method:'POST',headers:{...headers,'Idempotency-Key':k,'Content-Type':'application/json'},body:JSON.stringify(data)})
const sample={...(await get('fixtures'))[0],dataIsFictional:true}

test('Founder authentication',async()=>{
 for(const path of ['tasks','fixtures','audit-events'])
   assert.equal((await fetch(url+path)).status,401)
})
test('Invalid input cannot create tasks',async()=>{
 const before=await get('tasks')
 for(const patch of [{dataIsFictional:false},{title:''},{description:'a'.repeat(2001)},{requestedOutcome:'x'.repeat(501)},{title:'Unapproved data'},{priority:'urgent'}]){
  const r=await post({...sample,...patch},crypto.randomUUID())
  assert.equal(r.status,422)
  assert.ok((await r.json()).error.fields[Object.keys(patch)[0]])
 }
 assert.equal((await post(sample,'invalid')).status,400)
 assert.deepEqual(await get('tasks'),before)
})
test('Concurrent submissions create one task and one audit event',async()=>{
 const responses=await Promise.all([post(sample),post(sample),post(sample)])
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,200,201])
 const rows=await Promise.all(responses.map(r=>r.json()))
 const row=rows[0]
 assert.equal(row.priority,'medium')
 assert.deepEqual(rows,[row,row,row])
 assert.deepEqual(await get('tasks/'+row.id),row)
 assert.equal((await post({...sample,priority:'high'})).status,409)
 assert.equal((await get('tasks')).items.filter(t=>t.intake_id===row.intake_id).length,1)
 assert.equal((await get('audit-events')).items.filter(a=>a.subject===row.id).length,1)
})
