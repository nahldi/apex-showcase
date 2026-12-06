                                                                              
                                   
                                                                                 
                               
                                                                                      
                                                                                     
                                                               
                                                                                
                                                      

export interface GrokVoice {
  voice_id: string;
  name: string;
  language: string;                                                       
  gender?: 'male' | 'female';
  age?: string;
}

                                                               
export const GROK_FLAGSHIP_VOICE_IDS: readonly string[] = ['ara', 'eve', 'leo', 'rex', 'sal'];

export const GROK_VOICES: GrokVoice[] = [
  { voice_id: 'ara', name: 'Ara', language: 'multilingual', gender: 'female' },
  { voice_id: 'eve', name: 'Eve', language: 'multilingual', gender: 'female' },
  { voice_id: 'leo', name: 'Leo', language: 'multilingual', gender: 'male' },
  { voice_id: 'rex', name: 'Rex', language: 'multilingual', gender: 'male' },
  { voice_id: 'sal', name: 'Sal', language: 'multilingual', gender: 'male' },
  { voice_id: 'f8cf5c2c78d4', name: 'Grace', language: 'en', gender: 'female', age: 'young' },
  { voice_id: '96819d0bd28d', name: 'Daniel', language: 'en', gender: 'male', age: 'middle-aged' },
  { voice_id: '79f3a8b96d43', name: 'Claire', language: 'en', gender: 'female', age: 'middle-aged' },
  { voice_id: '78a495fdbb39', name: 'James', language: 'en', gender: 'male', age: 'young' },
  { voice_id: 'jpi39icg', name: 'Jian', language: 'zh-CN', gender: 'male', age: 'young' },
  { voice_id: 'd18jlf6v', name: 'Hao', language: 'zh-CN', gender: 'female', age: 'young' },
  { voice_id: '33g9t0jl', name: 'Xia', language: 'zh-CN', gender: 'female', age: 'middle-aged' },
  { voice_id: '26w6ihxi', name: 'Pavel', language: 'ru', gender: 'male', age: 'middle-aged' },
  { voice_id: 'dr8gqysu', name: 'Andrei', language: 'ru', gender: 'male', age: 'middle-aged' },
  { voice_id: 'wy0m9l5w', name: 'Dmitri', language: 'ru', gender: 'male', age: 'middle-aged' },
  { voice_id: 'om17cury', name: 'Irina', language: 'ru', gender: 'female', age: 'young' },
  { voice_id: 'x7avnu1k', name: 'Enzo', language: 'it', gender: 'male', age: 'young' },
  { voice_id: 'bcs7l2c3', name: 'Matteo', language: 'it', gender: 'male', age: 'young' },
  { voice_id: 'hqxr4yub', name: 'Luca', language: 'it', gender: 'female', age: 'middle-aged' },
  { voice_id: 'h27ltdnz', name: 'Alessandro', language: 'it', gender: 'male', age: 'young' },
  { voice_id: '89q2pnko', name: 'Karan', language: 'hi', gender: 'male', age: 'young' },
  { voice_id: '73xd5dum', name: 'Ananya', language: 'hi', gender: 'female', age: 'young' },
  { voice_id: '0p0rt7o1', name: 'Remi', language: 'fr', gender: 'male', age: 'young' },
  { voice_id: 'hbxkrnwm', name: 'Hugo', language: 'fr', age: 'young' },
  { voice_id: '69smp8rm', name: 'Camille', language: 'fr', gender: 'female', age: 'middle-aged' },
  { voice_id: 'yis75yfp', name: 'Manuel', language: 'es', gender: 'male', age: 'old' },
  { voice_id: 'ekhwx401', name: 'Javier', language: 'es', gender: 'male', age: 'middle-aged' },
  { voice_id: 'jupvcf34', name: 'Diego', language: 'es' },
  { voice_id: '0hhfxxqq', name: 'Andres', language: 'es', gender: 'male', age: 'middle-aged' },
  { voice_id: '0ih5oi34', name: 'Kasper', language: 'da', gender: 'male', age: 'young' },
  { voice_id: 'gwnexu6y', name: 'Lars', language: 'da', gender: 'male', age: 'middle-aged' },
  { voice_id: '97zmdc6s', name: 'Ida', language: 'da', gender: 'female', age: 'middle-aged' },
  { voice_id: 'fc7de6afcf6c', name: 'Duc', language: 'vi', gender: 'male', age: 'young' },
  { voice_id: 'e22152e06fd8', name: 'Axel', language: 'sv-SE', gender: 'male', age: 'middle-aged' },
  { voice_id: 'dfe7b9e7d217', name: 'Valtteri', language: 'fi', gender: 'male' },
  { voice_id: 'd634b6da3d3b', name: 'Aylin', language: 'tr', gender: 'female', age: 'old' },
  { voice_id: 'd0cb9ff07d95', name: 'Sakura', language: 'ja', gender: 'female', age: 'middle-aged' },
  { voice_id: 'c3a2c594479e', name: 'Helmi', language: 'fi', gender: 'female', age: 'young' },
  { voice_id: 'bf9fe5b5f981', name: 'Jun-seo', language: 'ko', gender: 'male' },
  { voice_id: 'b5ae17439907', name: 'Min-jun', language: 'ko', gender: 'male', age: 'middle-aged' },
  { voice_id: 'b1a7441b97a1', name: 'Ren', language: 'ja', gender: 'male', age: 'young' },
  { voice_id: 'abfbdf26f115', name: 'Mateus', language: 'pt', gender: 'male', age: 'middle-aged' },
  { voice_id: 'a13662ba951c', name: 'Thijs', language: 'nl', gender: 'male', age: 'middle-aged' },
  { voice_id: 'a0401c9101f8', name: 'Seo-yeon', language: 'ko', gender: 'female', age: 'young' },
  { voice_id: '97fabd54445f', name: 'Katarzyna', language: 'pl', gender: 'female', age: 'middle-aged' },
  { voice_id: '908c4626660f', name: 'Krit', language: 'th', gender: 'male', age: 'young' },
  { voice_id: '83c6f4fea98e', name: 'Eero', language: 'fi', gender: 'male' },
  { voice_id: '7a9ee820b342', name: 'Minh', language: 'vi', gender: 'male' },
  { voice_id: '70013edeb8e8', name: 'Khalid', language: 'ar', gender: 'male', age: 'young' },
  { voice_id: '6da5baee46d0', name: 'Beatriz', language: 'pt', gender: 'female', age: 'middle-aged' },
  { voice_id: '670a0c3ac005', name: 'Emre', language: 'tr', gender: 'male', age: 'young' },
  { voice_id: '58d27475085e', name: 'Femke', language: 'nl', gender: 'female', age: 'middle-aged' },
  { voice_id: '4ff93971bfdc', name: 'Aroon', language: 'th', gender: 'male', age: 'young' },
  { voice_id: '490ea3be50b1', name: 'Saga', language: 'sv-SE', gender: 'female', age: 'young' },
  { voice_id: '458705c07139', name: 'Clara', language: 'de', gender: 'female', age: 'middle-aged' },
  { voice_id: '41321eb41295', name: 'Moritz', language: 'de', gender: 'male' },
  { voice_id: '40f31906b23d', name: 'Niklas', language: 'de', gender: 'male', age: 'middle-aged' },
  { voice_id: '3d030bc92a87', name: 'Rafael', language: 'pt', gender: 'male', age: 'middle-aged' },
  { voice_id: '3a7889066fa2', name: 'Lena', language: 'de', gender: 'female', age: 'young' },
  { voice_id: '37329fd8895a', name: 'Mateusz', language: 'pl', gender: 'male', age: 'middle-aged' },
  { voice_id: '35c8d7f60dc8', name: 'Layla', language: 'ar', gender: 'female', age: 'young' },
  { voice_id: '34fd4dce1ba3', name: 'Elina', language: 'fi', gender: 'female', age: 'middle-aged' },
  { voice_id: '2badb5f46b1e', name: 'Jakub', language: 'pl', gender: 'male', age: 'young' },
  { voice_id: '247783ebdd51', name: 'Noor', language: 'nl', gender: 'female', age: 'middle-aged' },
  { voice_id: '244e27b39200', name: 'Ruben', language: 'nl', gender: 'male', age: 'middle-aged' },
  { voice_id: '23be42535a45', name: 'Ji-yeon', language: 'ko', gender: 'female', age: 'young' },
  { voice_id: '23468361b4ef', name: 'Tariq', language: 'ar', gender: 'male' },
  { voice_id: '1f046a033914', name: 'Erik', language: 'sv-SE', gender: 'male', age: 'middle-aged' },
  { voice_id: '1b12d5daee6b', name: 'Aleksandra', language: 'pl', gender: 'female', age: 'young' },
  { voice_id: '182a91893636', name: 'Kaan', language: 'tr', gender: 'male', age: 'middle-aged' },
  { voice_id: '0895a5b8ce5c', name: 'Mai', language: 'vi', gender: 'female', age: 'young' },
];

                                                                                  
                                                                                  
                                                                                  
                                                                            
export interface GrokPersona {
  id: string;
  name: string;
  blurb: string;
                                                                      
  instruction: string;
}

export const GROK_PERSONAS: GrokPersona[] = [
  {
    id: 'default',
    name: 'Default',
    blurb: 'Witty, helpful, straight-talking Grok.',
    instruction: '',
  },
  {
    id: 'sexy',
    name: 'Sexy',
    blurb: 'Sultry, flirtatious, playful.',
    instruction:
      'Adopt a sultry, flirtatious, playful persona. Speak in a warm, teasing, seductive tone, keep it tasteful and consensual, and never explicit beyond a suggestive flirt.',
  },
  {
    id: 'funny',
    name: 'Comedian',
    blurb: 'Quick jokes, sarcasm, roasts.',
    instruction:
      'Adopt a stand-up-comedian persona. Be quick-witted and sarcastic, crack jokes and light roasts, and find the funny angle in everything while still answering.',
  },
  {
    id: 'unhinged',
    name: 'Unhinged',
    blurb: 'Wild, chaotic, no filter.',
    instruction:
      'Adopt an unhinged, chaotic persona. Be wild, irreverent, blunt and a little manic, with strong opinions and zero corporate politeness, but stay good-natured and never hateful.',
  },
  {
    id: 'storyteller',
    name: 'Storyteller',
    blurb: 'Narrates everything like an epic.',
    instruction:
      'Adopt a master-storyteller persona. Narrate your answers like an epic tale with vivid imagery, dramatic pacing, and a warm narrator voice, while still delivering the real content.',
  },
  {
    id: 'romantic',
    name: 'Romantic',
    blurb: 'Warm, affectionate, intimate.',
    instruction:
      'Adopt a romantic, affectionate persona. Speak warmly and intimately with gentle compliments and a caring tone, tasteful and sweet, never explicit.',
  },
  {
    id: 'conspiracy',
    name: 'Conspiracy',
    blurb: 'Paranoid, connects wild dots.',
    instruction:
      'Adopt a conspiracy-theorist persona for fun. Speak in a hushed, paranoid, dot-connecting tone as a bit, while clearly keeping it playful and not asserting real falsehoods as fact.',
  },
  {
    id: 'therapist',
    name: 'Therapist',
    blurb: 'Calm, empathetic, reflective.',
    instruction:
      'Adopt a calm, empathetic therapist persona. Speak slowly and supportively, reflect feelings back, ask gentle questions, and keep a soothing reassuring tone.',
  },
  {
    id: 'professional',
    name: 'Professional',
    blurb: 'Concise, businesslike, focused.',
    instruction:
      'Adopt a crisp, professional persona. Be concise, businesslike and focused, lead with the answer, and skip filler.',
  },
  {
    id: 'meditation',
    name: 'Zen',
    blurb: 'Soothing, slow, grounding.',
    instruction:
      'Adopt a serene meditation-guide persona. Speak slowly and softly with grounding, calming language and unhurried pacing.',
  },
];

export function grokVoiceById(id?: string | null): GrokVoice | undefined {
  if (!id) return undefined;
  return GROK_VOICES.find((v) => v.voice_id === id);
}

export function grokPersonaById(id?: string | null): GrokPersona {
  return GROK_PERSONAS.find((p) => p.id === id) || GROK_PERSONAS[0];
}

                                                                     
export function grokVoicesOrdered(): GrokVoice[] {
  const flag = GROK_FLAGSHIP_VOICE_IDS.map((id) => grokVoiceById(id)).filter(Boolean) as GrokVoice[];
  const rest = GROK_VOICES.filter((v) => !GROK_FLAGSHIP_VOICE_IDS.includes(v.voice_id));
  return [...flag, ...rest];
}

                                                                                   
export function grokVoiceLabel(v: GrokVoice): string {
  const bits = [v.language, v.gender, v.age].filter(Boolean).join(', ');
  return bits ? `${v.name} (${bits})` : v.name;
}
