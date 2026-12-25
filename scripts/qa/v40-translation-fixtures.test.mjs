import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {paragraphs, pages, directions, score, compareBackground, report} from './v40-translation-fixtures.mjs'

test('four development sets and every explicit pair in LanguagePicker',()=>{
  const languages=Array.from(readFileSync('src/lib/translate-utils.ts','utf8')
    .matchAll(/^    code: "([^"]+)"/gm), m=>m[1])
  assert.equal(directions.length,languages.length*(languages.length-1))
  for (const a of languages) for (const b of languages) {
    assert.equal(directions.filter(d=>d.sourceLang===a && d.targetLang===b).length,Number(a!==b))
  }
  const records=[...paragraphs,...pages,...pages.flatMap(p=>p.bubbles),...directions]
  assert.equal(new Set(records.map(r=>r.id)).size,records.length)
  for(const lang of ['en','zh-CN','ja','ko']) {
    assert.equal(paragraphs.filter(p=>p.sourceLang===lang).length,10)
    assert.equal(pages.filter(p=>p.sourceLang===lang).length,5)
    assert.equal(pages.filter(p=>p.sourceLang===lang && !p.bubbles.length).length,1)
  }
})

const correct=r=>({id:r.id,text:r.expected,speaker:r.speaker,box:r.box,ocr:r.source})
test('detect dropped, duplicated, extra and semantically changed lines',()=>{
  const refs=paragraphs.slice(0,10)
  const responses=refs.map(correct)
  const clean=score(refs,responses)
  assert.deepEqual(clean.exact,[10,10])
  assert.deepEqual(clean.negation,[0,3])
  responses[0].text='Mai, mở cổng số 17!'
  responses[1].speaker='An'
  responses[4].text='Vui lòng giữ khoảng cách 15 km.'
  responses.splice(6,1)
  responses.push(responses[3],{id:'extra',text:'Lạ'})
  const result=score(refs,responses)
  for(const key of ['name','negation','number','unit','speaker','missing']) assert.equal(result[key][0],1,key)
  assert.deepEqual(result.extra,[2,11])
  assert.ok(result.review.includes(refs[0].id))
})

test('region and OCR errors have independent denominators',()=>{
  const refs=pages[1].bubbles
  const responses=refs.map(correct)
  responses[0].ocr='Wait'
  responses[1].box=[0,0,1,1]
  assert.deepEqual(score(refs,responses).cer,[1,9])
  assert.deepEqual(score(refs,responses).detected,[1,2])
  assert.deepEqual(score(refs,[]).cer,[9,9])
  assert.deepEqual(score([],[]).detected,[0,0])
  assert.deepEqual(score([],[responses[0]]).extra,[1,1])
})

test('changes outside the approved erasure area are counted, including silent pages',()=>{
  const a=Buffer.alloc(12), b=Buffer.alloc(12,255)
  assert.deepEqual(compareBackground(a,b,2,2,[[0,0,1,1]]),[3,3])
  assert.deepEqual(compareBackground(a,b,2,2,[]),[4,4])
  assert.deepEqual(compareBackground(a,a,2,2,[]),[0,4])
  assert.throws(()=>compareBackground(a,Buffer.alloc(1),2,2,[]))
})

test('silent pages need an explicit outcome and observations never cross languages',async()=>{
  const rows={
    paragraphs:paragraphs.map(r=>({...correct(r),sourceLang:r.sourceLang})),
    directions:directions.map(correct),
    bubbles:pages.flatMap(p=>p.bubbles.map(r=>({...correct(r),sourceLang:r.sourceLang}))),
    pages:pages.map(p=>({id:p.id,status:p.bubbles.length?'complete':'no_text'})),
  }
  rows.pages[2].status='ocr_failed'
  const result=await report(rows)
  assert.deepEqual(result.en.pages.correct,[4,5])
  assert.deepEqual(result.en.pages.review,['en-p3'])
  assert.deepEqual(result.ko.pages.correct,[5,5])
  assert.deepEqual(result.en.comic.exact,[8,8])
  assert.deepEqual(result.directions.exact,[110,110])
  assert.deepEqual(result.ko.pages.changedPixels,[0,0])
  rows.bubbles[0].sourceLang='unknown'
  await assert.rejects(report(rows))
})
