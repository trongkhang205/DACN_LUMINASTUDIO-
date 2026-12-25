import test from "node:test"
import assert from "node:assert/strict"
import { runCase, guardRequest } from "./local-app.mjs"

test("only the local relay and expected model may be used",()=>{
  assert.throws(()=>guardRequest("https://example.org/api/chat",{}))
  assert.throws(()=>guardRequest("http://127.0.0.1:18093/api/chat",{body:'{"model":"wrong"}'}))
  assert.doesNotThrow(()=>guardRequest("http://127.0.0.1:18093/api/tags",{}))
})
test("adapter never sends rubric and records provider",async()=>{
  const row=await runCase({id:"sample",input:"hello",task:"write",context:[],must:["xin chào"]},
    {write:"Do it"},null,async (input,history,opts)=>{
      assert.equal(input,"hello")
      assert.equal(opts.systemPrompt,"Do it")
      assert.equal(opts.forceLocalOnly,true)
      opts.onProvider("ollama:lumina-story:4b")
      return "xin chào"
    })
  assert.equal(row.provider,"ollama:lumina-story:4b")
  assert.equal(row.text,"xin chào")
})
test("translation endpoint response retains actual fallback",async()=>{
  const row=await runCase({id:"t",group:"translation",input:"hello",lang:"en"},
    {},async()=>Response.json({translatedText:"xin chào",provider:"nmt"}))
  assert.equal(row.provider,"nmt")
})
