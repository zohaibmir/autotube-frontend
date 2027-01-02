import { Link, useLocation } from 'react-router-dom'
import Navbar from '@components/Navbar'
import Footer from '@components/Footer'
import SEO, { SITE_URL } from '@components/SEO'
import { films } from '../content/showcase'

const guides = [
  {
    path: '/ai-film-generator', title: 'AI film generator',
    description: 'Turn a story into a storyboard, direct each shot and assemble an AI short film with recurring characters, dialogue and music in Plotfinch.',
    example: 'A dragon meets a stranger', film: 0,
    steps: [
      ['Write the change', 'A mage enters the ruins expecting a fight. She earns the dragon’s trust. Give the AI Director that turning point so each scene has a purpose.'],
      ['Set the visual references', 'Save the mage, cloak, staff and ruins in the Film Bible. Check those details in each storyboard frame before spending credits on movement.'],
      ['Test one difficult shot', 'Try the reflection in the dragon’s eye first. Compare takes, then animate the surrounding shots and balance dialogue with the score.'],
    ],
    guide: '/blog/cinematic-studio-create-your-first-ai-film', link: 'Read the filmmaking guide',
  },
  {
    path: '/youtube-shorts-maker', title: 'YouTube Shorts maker',
    description: 'Create a vertical Short from a topic or an existing video. Choose a focused opening, review captions and prepare a portrait cut for YouTube.',
    example: 'One reveal in 18 seconds', film: 0,
    steps: [
      ['Choose one question', 'What is the mage looking at? Open on her reaction. Save the full dragon reveal for the final beat.'],
      ['Frame for a phone', 'Start in 9:16 or pick a moment from a longer video. Preview the crop and keep faces and captions away from the bottom controls.'],
      ['Check the silent version', 'Watch once with sound off. If the reveal still makes sense, choose a title and review your connected channel before scheduling.'],
    ],
    guide: '/blog/shorts-reels-tiktok-purpose-built-vertical-video', link: 'See the vertical video workflow',
  },
  {
    path: '/faceless-video-generator', title: 'Faceless video generator',
    description: 'Create narrated YouTube videos without appearing on camera. Bring your script or start from a topic, pair narration with footage and review the edit.',
    example: 'Why do bridges sway?', film: 1,
    steps: [
      ['Start with a visible question', 'Open with a moving bridge, then ask why a rigid structure can move. Paste a fact-checked script or review an AI draft before recording.'],
      ['Match each sentence to a visual', 'Use real footage to show the bridge deck. Switch to a clearly labelled illustration for forces the camera cannot show. Check each clip against the narration.'],
      ['Listen before publishing', 'Choose a channel voice, check the pronunciation of technical terms and lower music under the explanation. Add captions and cite your sources in the description.'],
    ],
    guide: '/blog/stock-footage-vs-ai-images-scene-planning', link: 'Compare stock footage and AI images',
  },
]

const comparisons = [
  {
    path: '/compare/plotfinch-vs-ltx-studio', title: 'Plotfinch vs LTX Studio',
    description: 'Compare two AI filmmaking workflows for storyboard planning, character continuity and delivering a finished film to a YouTube channel.',
    name: 'LTX Studio', url: 'https://ltx.studio/',
    other: 'LTX Studio offers a dynamic storyboard, timeline editor and sound design. Start there if your team wants to explore visual directions from a script and evaluate a dedicated filmmaking workspace.',
    ours: 'Try Plotfinch if you plan to release episodes on a channel. Save recurring characters, check wardrobe changes in the storyboard, compare takes and plan the next upload in the same workspace.',
    test: 'Give each tool a three-shot scene. Change the character’s jacket only for the final shot. Compare how easily you can preserve the face, replace one take and estimate the cost of the finished sequence.',
    next: guides[0],
  },
  {
    path: '/compare/plotfinch-vs-invideo', title: 'Plotfinch vs InVideo AI',
    description: 'Compare prompt-based video creation with a channel workflow for narrated videos, recurring uploads and Shorts. Try the same brief in both editors.',
    name: 'InVideo AI', url: 'https://invideo.io/ai-video-generator/',
    other: 'InVideo AI describes a prompt-to-video workflow that combines visuals, voiceovers, music and editing. Try it when you want a first draft from a short description.',
    ours: 'Try Plotfinch when you already have scripts or a backlog of topics. Set a channel voice and language, plan the queue, then review the main video and its companion Shorts.',
    test: 'Use the same 150-word script and ask for a narrated explainer and a vertical cut. Check pronunciation, visual accuracy and caption placement. Count corrections and compare the total cost after revisions.',
    next: guides[2],
  },
]

export default function CreatorPage() {
  const path = useLocation().pathname.replace(/\/$/, '').toLowerCase()
  const guide = guides.find(item => item.path === path)
  const compare = comparisons.find(item => item.path === path)
  const film = films.find(item => item.path === path)
  const { title, description } = guide ?? compare ?? film ?? {
    title: 'AI film gallery', description: 'Watch short scenes made in Plotfinch and see how framing, character references and editing choices shape each story.',
  }
  const sample = films[guide?.film ?? 0]
  return <>
    <Navbar />
    <SEO title={title} description={description} path={path} jsonLd={film ? {
      '@context': 'https://schema.org', '@type': 'VideoObject', name: title + ' — silent preview',
      description, thumbnailUrl: SITE_URL + film.poster, contentUrl: SITE_URL + film.src,
      duration: 'PT18S', width: film.width, height: film.height,
    } : undefined} />
    <main className="creator-page">
      <div className="site-container">
        <p className="creator-label">{film ? film.format : compare ? 'Workflow comparison' : 'Made with Plotfinch'}</p>
        <h1>{title}</h1>
        <p className="creator-lead">{description}</p>
        {film ? <>
          <video controls playsInline preload="none" poster={film.poster} src={film.src} width={film.width} height={film.height} aria-label={film.title + ' silent excerpt'} />
          <p>18 seconds · Silent excerpt</p>
          <h2>How the scene works</h2><p>{film.notes}</p>
          <Link to={film.guide}>{film.label} →</Link>
        </> : compare ? <>
          <h2>When to try {compare.name}</h2><p>{compare.other}</p>
          <a href={compare.url}>Visit {compare.name} ↗</a>
          <h2>When to try Plotfinch</h2><p>{compare.ours}</p>
          <h2>A practical side-by-side test</h2><p>{compare.test}</p>
          <Link to={compare.next.path}>Explore the {compare.next.title} →</Link>
        </> : guide ? <>
          <Link className="public-primary-action" to="/signup">Start planning free →</Link>
          <p>Film planning is free. Cinematic rendering and export require a paid plan. <Link to="/pricing">Compare costs</Link></p>
          <h2>{guide.example}</h2>
          <ol>{guide.steps.map(([name, text]) => <li key={name}><h3>{name}</h3><p>{text}</p></li>)}</ol>
          <Link to={guide.guide}>{guide.link} →</Link>
          <h2>{guide.film ? 'Another approach to visual storytelling' : 'Watch the example'}</h2>
          <Link to={sample.path}>{sample.title} · {sample.format} →</Link>
        </> : <div className="creator-gallery">{films.map(item =>
          <Link to={item.path} key={item.path}><img src={item.poster} alt="" /><h2>{item.title}</h2>{item.format} · 18s silent preview →</Link>
        )}</div>}
        <nav aria-label="More creator resources">
          {[...guides, ...comparisons, { path: '/gallery', title: 'AI film gallery' }].filter(item => item.path !== path).map(item =>
            <Link key={item.path} to={item.path}>{item.title}</Link>)}
        </nav>
      </div>
    </main>
    <Footer />
  </>
}
