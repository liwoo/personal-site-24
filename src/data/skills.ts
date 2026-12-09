export interface AgentSkill {
  slug: string;
  name: string;
  /** The `name` in the skill's SKILL.md frontmatter. */
  skillName: string;
  /** One line on what it does. */
  tagline: string;
  /** One concrete result worth pointing at. */
  proof: string;
  repo: string;
  /** Shell commands to install the skill. */
  install: string;
  /** What to type to your coding agent once it's installed. */
  ask: string;
  /** A `~/assets/...` path, resolved with findImage(). */
  image: { src: string; alt: string };
}

export const skills: AgentSkill[] = [
  {
    slug: 'agent-governance-scorecard',
    name: 'Agent Governance Scorecard',
    skillName: 'agent-governance-scorecard',
    tagline: 'Finds what your AI agent can get wrong, down to the file and line.',
    proof: 'The sample refunds agent scores 8/100. A human can say "no" and it still pays out.',
    repo: 'https://github.com/liwoo/agentic-governance-skills',
    install: 'npx skills add liwoo/agentic-governance-skills',
    ask: 'Run a governance scorecard on this repo.',
    image: {
      src: '~/assets/images/skills/governance-scorecard.png',
      alt: 'The governance scorecard for Northstar, a sample refunds agent',
    },
  },
  {
    slug: 'portal-ux-check',
    name: 'Portal UX Check',
    skillName: 'portal-ux-check',
    tagline: 'Checks your portal screens against 40 usability rules learned with cashiers on cheap phones in rural Malawi.',
    proof: 'On a real loans portal it found the status column 8th of 9, and a "today" that was yesterday between midnight and 2am.',
    repo: 'https://github.com/liwoo/portal-ux-check',
    install: 'npx skills add liwoo/portal-ux-check',
    ask: 'Run a portal UX check on this branch.',
    image: {
      src: '~/assets/images/skills/portal-ux-check.jpg',
      alt: 'A portal UX check report for a loans grid: status-tinted rows and the 3 findings to fix first',
    },
  },
  {
    slug: 'truescreen',
    name: 'truescreen',
    skillName: 'software-reveal-video',
    tagline: 'Launch videos rendered from your real React components.',
    proof: 'Every pixel of UI in the film is your app, so a redesign is just a re-render.',
    repo: 'https://github.com/liwoo/truescreen',
    install: 'git clone https://github.com/liwoo/truescreen\ncp -r truescreen/skill .claude/skills/software-reveal-video',
    ask: 'Make a 30-second reveal of my dashboard.',
    image: {
      src: '~/assets/images/skills/truescreen.jpg',
      alt: "A frame from truescreen's example reveal: the real customers list, a fingertip about to tap a row",
    },
  },
  {
    slug: 'evidence-explainer',
    name: 'evidence-explainer',
    skillName: 'evidence-explainer',
    tagline: 'Turns a voice note into a 1-minute vertical explainer that proves every claim.',
    proof: 'A 4-min voice memo becomes a 60s TikTok with 10 real website screenshots, 9 logos, and a diagram.',
    repo: 'https://github.com/liwoo/evidence-explainer',
    install: 'git clone https://github.com/liwoo/evidence-explainer ~/.claude/skills/evidence-explainer\n~/.claude/skills/evidence-explainer/scripts/setup_whisper.sh',
    ask: 'Make a 1-minute explainer from this voice note, with website evidence and logos.',
    image: {
      src: '~/assets/images/skills/evidence-explainer.jpg',
      alt: "A contact sheet of evidence-explainer's example video: zoomed website screenshots, logos, and a diagram explaining how Malawian apps issue Visa cards",
    },
  },
  {
    slug: 'camera-longform',
    name: 'camera-longform',
    skillName: 'camera-longform',
    tagline: 'Turns a raw piece-to-camera take into a YouTube deep dive, with the explanation drawn on.',
    proof: 'A 27-min take on agent drift became a 16-min video with 38 graphic scenes and never more than 3s of plain talking head.',
    repo: 'https://github.com/liwoo/camera-longform',
    install: 'git clone https://github.com/liwoo/camera-longform ~/.claude/skills/camera-longform\n~/.claude/skills/camera-longform/scripts/setup_whisper.sh',
    ask: 'Make the long-form from this footage, with the sources on screen.',
    image: {
      src: '~/assets/images/skills/camera-longform.jpg',
      alt: '4 frames from the agent drift long-form: a highlighted news page, an architecture diagram, a stamped drift alert, and the speaker beside a side panel',
    },
  },
];
