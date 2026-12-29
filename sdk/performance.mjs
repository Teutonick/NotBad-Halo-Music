// Appended to the private procedural modules by build-engine.mjs.
const S = core.HaloSounds
export const capabilities = Object.freeze({
  apiVersion: 1, version: '1.0.0', worlds: ['ambient','water'],
  sounds: Object.fromEntries(['ambient','water'].map(world => [world,
    Object.values(S.banksFor(world)).flatMap(bank => bank.sounds.filter(p => !p.sampleBank).map(p => p.id))]))
})
const sections = ['Intro','A','A′','B','Development','A″','Return','Outro']
const unit = x => Math.max(0, Math.min(1, x))

// The same score path drives offline checks and live scheduling.
export function createScore({world, seed, bpm, transpose=0, tracks=false, maxVoices=6, variationIndex=0}) {
  if (!capabilities.worlds.includes(world) || !Number.isInteger(seed) || seed<1 || seed>999999 ||
      !Number.isInteger(bpm) || bpm<30 || bpm>200 || !Number.isInteger(transpose) || Math.abs(transpose)>6 ||
      !Number.isInteger(maxVoices) || maxVoices<3 || maxVoices>8 || !Number.isInteger(variationIndex) || variationIndex<0 || variationIndex>99 || typeof tracks!=='boolean') throw RangeError('Invalid HALO recipe')
  const ensemble = S.phrases.slots.map((name,i) => {
    const t = {name, setup:world, ...S.roles.initial(world,name)}
    Object.assign(t,S.randomizeTrack(t,i,seed,4))
    if (S.soundFor(t).sampleBank) {
      const pool = S.roles.pool(t,S.banksFor(world),false).filter(c => !c.sound.sampleBank)
      const choice = pool[seed%pool.length]
      Object.assign(t,{instrument:choice.instrument,sound:choice.sound.id})
    }
    return t
  })
  const mix = S.randomizeArrangement(ensemble,seed)
  ensemble.forEach((t,i) => Object.assign(t,mix[i],{on:true,level:Math.min(70,t.level),density:100}))
  S.arrange(ensemble)
  const base = ensemble.map(t => ({...t}))
  let state = {energy:.4,density:.4,brightness:.5,variation:.4,tension:0,motion:.5}
  let target = {...state}, cue = '', finishAt = Infinity, section, active=[], motif=seed
  function setState(next) {
    for (const key of Object.keys(state)) if (Number.isFinite(next[key])) target[key]=unit(next[key])
  }
  function step(n) {
    const bar=Math.floor(n/16), phrase=Math.floor(bar/4), chapter=Math.floor(phrase/16)
    const part=Math.floor(phrase/2)%8, ending=bar>=finishAt
    if (bar>=finishAt+1) return []
    if (n%16===0) {
      for (const key of Object.keys(state)) state[key]+=(target[key]-state[key])*(n===0?1:.48)
      section=ending?'Outro':part===7&&!tracks?'Bridge':sections[part]
      const root=(seed+variationIndex*17+(tracks?chapter*97:0)-1)%999999+1
      // Return to the opening material between contrasting phrases.
      if (bar%4===0) {
        const contrast=part===3 || part===4 || (phrase%2 && part!==6 && state.variation>.35)
        motif=contrast?(root+phrase*13+Math.round(state.tension*5))%999999+1:root
      }
      const soft=ending || (part===0 && (tracks||chapter===0)) || (part===7 && tracks)
      const count=Math.min(maxVoices,soft?3:3+Math.round(state.density*4)+(part===4?1:0))
      const order=soft?[7,5,4]:state.motion>.48?[5,4,0,7,2,6,1,3]:[5,7,4,3,6,0,2,1]
      active=order.slice(0,count)
      ensemble.forEach((t,i)=>{
        t.level=base[i].level*(.55+.45*state.energy)
        t.character=Math.round(base[i].character*.55+45*state.brightness)
      })
    }
    const events=[]
    const gesture=n%4===0?cue:''
    if (gesture) cue=''
    for (const i of active) {
      const t=ensemble[i], local=n%64
      const accent=(gesture==='resolve'&&i===7)||(gesture==='accent'&&i===5)
      const cadence=(ending||tracks&&bar%64===63)
      if (cadence && n%16>3) continue
      if (!accent && !(cadence&&n%16===0) && !S.shouldTrigger(t,i,local,motif,4)) continue
      const resolve=cadence||gesture==='resolve'
      const notes=S.notesFor(t,i,resolve?0:bar%4,resolve?0:n%16,motif,transpose,4,resolve?0:local)
      events.push({i,notes,velocity:accent?.94:S.velocityFor(t,i,local,motif,4)})
    }
    return events
  }
  return {ensemble,step,setState,cue(type){if(['accent','resolve'].includes(type))cue=type},
    finish(bar){finishAt=Math.min(finishAt,bar)},
    status:()=>({section,motif,roles:active.map(i=>ensemble[i].role),finishAt})}
}

function perform(score,graph,n,at){
  const events=score.step(n)
  if (n%16===0) score.ensemble.forEach((_,i)=>graph.update(i,at))
  for (const {i,notes,velocity} of events) graph.play(i,notes,at,velocity,S.soundFor(score.ensemble[i]))
}

// Bounded preview for host acceptance tests. No realtime timers or device output.
export async function renderPreview(ctx,options,state){
  const score=createScore(options)
  const graph=core.HaloAudio.create(ctx,score.ensemble,55,{},undefined,options.bpm,ctx.destination)
  score.setState(state)
  try {
    for(let n=0;n<64;n++) perform(score,graph,n,.05+n*15/options.bpm)
    return await ctx.startRendering()
  } finally {graph.dispose()}
}

export function createHaloEngine({audioContext:ctx,destination,onError=()=>{},...options}) {
  const score=createScore(options), interval=15/options.bpm
  const bus=ctx.createGain()
  bus.connect(destination)
  const graph=core.HaloAudio.create(ctx,score.ensemble,55,{},undefined,options.bpm,bus)
  let timer, origin, n=0, closed=false
  function stop() {
    if (closed) return
    closed=true
    clearInterval(timer)
    const at=ctx.currentTime
    bus.gain.cancelScheduledValues(at)
    bus.gain.setTargetAtTime(0,at,.012)
    setTimeout(()=>{graph.dispose();bus.disconnect()},90)
  }
  function tick() {
    try {
      const now=ctx.currentTime
      if (origin+n*interval<now-.03) origin=now+.025-n*interval
      while (origin+n*interval<now+.16) {
        const at=origin+n*interval
        if (n>=(score.status().finishAt+1)*16) {
          if (now>=at-.01) stop()
          break
        }
        perform(score,graph,n,at)
        n++
      }
    } catch (error) {stop();onError(error)}
  }
  return {start(state){
    if (closed||timer!==undefined) return
    score.setState(state);origin=ctx.currentTime+.05;timer=setInterval(tick,25);tick()
  },setState:score.setState,cue:score.cue,stop,finish(){score.finish(Math.ceil(n/16))},
  status:()=>({...score.status(),bpm:options.bpm,bar:Math.floor(n/16)+1,nextPhrase:4*(Math.floor(n/64)+1)+1,closed})}
}
