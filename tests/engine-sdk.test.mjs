import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/build-engine.mjs',import.meta.url))])
const {createScore,capabilities}=await import('../artifacts/halo-engine/halo-engine.mjs')
for(const world of capabilities.worlds) test('Procedural '+world,()=>{
  for(let seed=1;seed<=64;seed++){
    const options={seed,world,bpm:96}
    const a=createScore(options),b=createScore(options)
    assert.equal(a.ensemble.length,8)
    for(const t of a.ensemble) assert.ok(capabilities.sounds[world].includes(t.sound),t.sound)
    let count=0
    for(let n=0;n<64;n++){
      const events=a.step(n)
      assert.deepEqual(events,b.step(n))
      for(const event of events) assert.ok([...event.notes,event.velocity].every(Number.isFinite))
      count+=events.length
    }
    assert.ok(count>0)
  }
})
