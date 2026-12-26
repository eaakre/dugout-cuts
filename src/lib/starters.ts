import {TimelineSchema, type Timeline} from './schema';

const make = (t: unknown): Timeline => TimelineSchema.parse(t);

export const starters: {key: string; name: string; blurb: string; make: () => Timeline}[] = [
  {
    key: 'story',
    name: 'Baseball history story',
    blurb: 'Hook, photo beats, payoff',
    make: () =>
      make({
        title: 'The day 42 changed baseball',
        theme: {font: 'anton', accent: '#F5C542', background: '#10231C'},
        scenes: [
          {id: 'hook', type: 'card', duration: 3, background: '#10231C', background2: '#1F4A39', overlays: [{type: 'text', text: 'One number is retired by **every team**', size: 'xl'}]},
          {id: 'debut', type: 'image', asset: null, placeholder: 'Photo of Ebbets Field or Jackie Robinson, 1947', duration: 4, motion: 'zoomIn', dim: 0.3, transition: 'fade', overlays: [{type: 'text', text: 'April 15, 1947', size: 'l', style: 'box', position: 'top'}, {type: 'lowerThird', title: 'Jackie Robinson', detail: 'Brooklyn Dodgers debut', at: 0.6}]},
          {id: 'number', type: 'card', duration: 3.5, background: '#7A1F1A', background2: '#B5382C', transition: 'zoom', overlays: [{type: 'stat', value: '42', label: 'Retired across MLB in 1997'}]},
          {id: 'end', type: 'card', duration: 2.5, transition: 'slide', overlays: [{type: 'text', text: 'Follow for more **baseball history**', size: 'l'}]},
        ],
      }),
  },
  {
    key: 'stat',
    name: 'Stat card',
    blurb: 'One player, one season',
    make: () =>
      make({
        title: 'Robinson 1949',
        theme: {font: 'bebas', accent: '#7CC4FF', background: '#0C2340'},
        scenes: [
          {id: 'open', type: 'card', duration: 2.5, background: '#0C2340', background2: '#1D4E89', overlays: [{type: 'text', text: 'An **MVP** season', size: 'xl'}]},
          {id: 'card', type: 'card', duration: 6, background: '#0C2340', background2: '#1D4E89', overlays: [{type: 'statCard', title: 'Jackie Robinson', subtitle: '1949 Brooklyn Dodgers', rows: [{label: 'Average', value: '.342'}, {label: 'Hits', value: '203'}, {label: 'RBI', value: '124'}, {label: 'Stolen bases', value: '37'}]}]},
        ],
      }),
  },
  {
    key: 'coach',
    name: 'Coaching clip',
    blurb: 'Your footage, three cues',
    make: () =>
      make({
        title: 'Fielding cues',
        theme: {font: 'inter', accent: '#B8F34A', background: '#16211B'},
        scenes: [
          {id: 'title', type: 'card', duration: 2, overlays: [{type: 'text', text: 'Ground balls: **3 quick cues**', size: 'xl'}]},
          {id: 'cue1', type: 'video', asset: null, placeholder: 'Clip: approach and footwork', in: 0, out: 4, transition: 'slide', overlays: [{type: 'text', text: '1. **Wide base**, hips down', style: 'box', position: 'top', size: 'm'}]},
          {id: 'cue2', type: 'video', asset: null, placeholder: 'Clip: glove work', in: 0, out: 4, transition: 'slide', overlays: [{type: 'text', text: '2. Glove **out front**', style: 'box', position: 'top', size: 'm'}]},
          {id: 'cue3', type: 'video', asset: null, placeholder: 'Clip: throw', in: 0, out: 4, transition: 'slide', overlays: [{type: 'text', text: '3. **Funnel** and throw', style: 'box', position: 'top', size: 'm'}]},
        ],
      }),
  },
  {
    key: 'blank',
    name: 'Blank',
    blurb: 'Start from your own media',
    make: () => make({title: 'New video', scenes: [{id: 'scene1', type: 'card', duration: 3, overlays: [{type: 'text', text: 'Your **title** here', size: 'xl'}]}]}),
  },
];
