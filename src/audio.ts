import lobbyTrack from './music/menu.mp3?inline';
import tableTrack from './music/table.mp3?inline';

type Cue = 'colorOpen'|'colorBlue'|'colorRed'|'colorGreen'|'colorYellow'|'challengeWon'|'challengeLost'|'scoreTick'|'crown'|'deal'|'play'|'draw'|'select'|'shuffle'|'finish'|'ready'|'luno'|'reverse'|'skip'|'wild'|'two'|'four'|'penalty'|'boost'|'seven'|'zero';

let context: AudioContext | undefined;
let effects: GainNode | undefined;
let musicOutput: GainNode | undefined;
let refreshMusic: (()=>void) | undefined;
type Track = 'menu'|'music';
const tracks:Record<Track,string> = {menu:lobbyTrack,music:tableTrack};
const decodedMusic = new Map<Track,Promise<AudioBuffer>>();
const cardFiles = import.meta.glob<string>('./card-audio/*.wav',{eager:true,query:'?inline',import:'default'});
const cardSamples = new Map<string,AudioBuffer>();
const cardPlacements = ['card-place-1','card-place-2','card-place-4'];
const cardSlides = ['card-slide-1','card-slide-4','card-slide-7'];
let placementIndex=0;
let slideIndex=0;
let effectsLevel = .9;
let musicLevel = .8;
let currentCall: SpeechSynthesisUtterance | undefined;

export function unlockAudio() {
  if (!context) {
    if (!window.AudioContext) return;
    context = new AudioContext();
    effects = context.createGain();
    effects.gain.value = effectsLevel * .62;
    effects.connect(context.destination);
    musicOutput = context.createGain();
    musicOutput.gain.value = musicLevel * .62;
    musicOutput.connect(context.destination);
    context.addEventListener('statechange',()=>refreshMusic?.());
    const decoder = context;
    for (const [path,url] of Object.entries(cardFiles)) {
      const name = path.slice(path.lastIndexOf('/')+1,-4);
      void fetch(url)
        .then(response=>response.arrayBuffer())
        .then(bytes=>decoder.decodeAudioData(bytes))
        .then(buffer=>{cardSamples.set(name,buffer)})
        .catch(()=>{});
    }
  }
  if (context.state === 'suspended') void context.resume().then(()=>refreshMusic?.()).catch(()=>{});
  else refreshMusic?.();
}

export function setAudioLevels(effectPercent:number, musicPercent:number) {
  effectsLevel = effectPercent / 100;
  musicLevel = musicPercent / 100;
  if (effectsLevel===0 && currentCall) {
    window.speechSynthesis.cancel();
    currentCall=undefined;
  }
  if (!context) return;
  effects?.gain.setTargetAtTime(effectsLevel * .62,context.currentTime,.025);
  musicOutput?.gain.setTargetAtTime(musicLevel * .62,context.currentTime,.025);
}

function pluck(bus:GainNode, note:number, at:number, level:number, duration:number, wave:OscillatorType = 'sine') {
  const ctx=bus.context;
  const osc=ctx.createOscillator();
  const envelope=ctx.createGain();
  osc.type=wave;
  osc.frequency.value=440*2**((note-69)/12);
  envelope.gain.setValueAtTime(.0001,at);
  envelope.gain.exponentialRampToValueAtTime(level,at+.014);
  envelope.gain.exponentialRampToValueAtTime(.0001,at+duration);
  osc.connect(envelope).connect(bus);
  osc.start(at);
  osc.stop(at+duration+.02);
}

function playSample(bus:GainNode, name:string, at:number, volume:number) {
  const buffer = cardSamples.get(name);
  if (!buffer) return;
  const clip = bus.context.createBufferSource();
  const gain = bus.context.createGain();
  clip.buffer=buffer;
  gain.gain.value=volume;
  clip.connect(gain).connect(bus);
  clip.start(at);
}

const motifs:Partial<Record<Cue,number[]>> = {
  colorOpen:[60,67],colorRed:[64],colorBlue:[67],colorGreen:[69],colorYellow:[72],
  challengeWon:[64,69,76],challengeLost:[64,61,54],
  scoreTick:[72],crown:[60,65,69,76],
  select:[69],finish:[60,64,67,71,76],ready:[60,67,74],luno:[72,76,81],
  reverse:[76,69,62,72],skip:[69,62],wild:[65,70,74],two:[54,58],four:[50,54,58,62],
  penalty:[48,45],boost:[57,64,71,76],seven:[62,69,65],zero:[67,64,62,60],
};

export function cue(name:Cue) {
  if (!context || !effects || context.state!=='running' || effectsLevel===0 || document.hidden) return;
  const at=context.currentTime+.006;
  const bus=effects;
  if (name==='luno' && window.speechSynthesis && !currentCall) {
    const speech=window.speechSynthesis;
    const language=document.documentElement.lang==='ru' ? 'ru' : 'en';
    const voice=speech.getVoices().find(item=>item.localService && item.lang.toLowerCase().startsWith(language));
    if (voice) {
      const call=new SpeechSynthesisUtterance(language==='ru' ? 'Луно!' : 'Luno!');
      call.voice=voice;
      call.pitch=1.06;
      call.rate=1.12;
      call.volume=.52*effectsLevel;
      call.onend=call.onerror=()=>{if(currentCall===call) currentCall=undefined;};
      currentCall=call;
      speech.speak(call);
    }
  }
  switch(name) {
    case 'deal':
    case 'draw': {
      const clip=cardSlides[slideIndex++ % cardSlides.length];
      playSample(bus,clip,at,name==='deal' ? .37 : .51);
      return;
    }
    case 'play':
      playSample(bus,cardPlacements[placementIndex++ % cardPlacements.length],at,.64);
      return;
    case 'shuffle':
      playSample(bus,'card-shuffle',at,.67);
      return;
  }
  motifs[name]?.forEach((n,i)=>pluck(bus,n,at+i*.077,.085,.30,'sine'));
}

function musicBuffer(ctx:AudioContext, track:Track) {
  const loaded=decodedMusic.get(track);
  if(loaded) return loaded;
  const pending=fetch(tracks[track]).then(response=>response.arrayBuffer()).then(data=>ctx.decodeAudioData(data));
  decodedMusic.set(track,pending);
  void pending.catch(()=>decodedMusic.delete(track));
  return pending;
}

export function startMusic(track:Track) {
  let buffer: AudioBuffer | undefined;
  let voice: {source:AudioBufferSourceNode; fade:GainNode; start:number} | null = null;
  let position=0;
  let hasRequested=false;
  let stopped=false;

  const stop = (fadeTime:number) => {
    if (!voice || !context || !buffer) return;
    const now=context.currentTime;
    const current=voice;
    voice=null;
    position=(position+now-current.start)%buffer.duration;
    current.fade.gain.cancelScheduledValues(now);
    current.fade.gain.setTargetAtTime(0,now,.065);
    current.source.onended=()=>{current.source.disconnect();current.fade.disconnect();};
    current.source.stop(now + fadeTime);
  };

  const refresh = () => {
    if (stopped || !context || !musicOutput) return;
    if (document.hidden || context.state!=='running') {stop(.12);return;}
    if (!buffer) {
      if (!hasRequested) {
        hasRequested=true;
        void musicBuffer(context,track).then(clip=>{buffer=clip;refresh();}).catch(()=>{});
      }
      return;
    }
    if (voice) return;
    const source=context.createBufferSource();
    const fade=context.createGain();
    const now=context.currentTime;
    source.buffer=buffer;
    source.loop=true;
    fade.gain.setValueAtTime(0,now);
    fade.gain.linearRampToValueAtTime(track==='menu'?.48:.37,now+.54);
    source.connect(fade).connect(musicOutput);
    source.start(now,position);
    voice={source,fade,start:now};
  };

  refreshMusic=refresh;
  document.addEventListener('visibilitychange',refresh);
  refresh();
  return () => {
    stopped=true;
    if (refreshMusic===refresh) refreshMusic=undefined;
    document.removeEventListener('visibilitychange',refresh);
    stop(.3);
  };
}
