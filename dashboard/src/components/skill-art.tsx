import type { ReactNode } from 'react';
import type { SkillCategory } from '@/lib/skill-categories';
import { cn } from '@/lib/utils';

/**
 * Each category's drawing, in a 240 by 96 box: ink lines, with one part that moves when its tile is pointed at or
 * chosen (globals.css, .skill-art). `art-move` goes to --to, `art-draw` draws itself, `art-fill` hides what is behind.
 */
const DRAWINGS: Record<SkillCategory, ReactNode> = {
  writing: (
    <>
      <path d="M70 22h100M70 40h76" />
      <path d="M70 66c8-12 14-12 18 0s10 12 16 0 12-12 18 0 10 10 16 0 10-8 16 0" opacity={0.35} />
      <path className="art-draw" pathLength={1} d="M70 66c8-12 14-12 18 0s10 12 16 0 12-12 18 0 10 10 16 0 10-8 16 0" />
      <g className="art-move [--to:translate(84px,0)]">
        <path className="art-fill" d="M70 66l4-14 24-24 10 10-24 24z" />
        <path d="M92 34l10 10" />
      </g>
    </>
  ),
  applications: (
    <>
      <g className="art-move [--to:translate(0,-16px)]">
        <path className="art-fill" d="M88 26h64v50H88z" />
        <path d="M98 38h44M98 48h30" />
      </g>
      <path className="art-fill" d="M76 46l44 26 44-26v42H76z" />
    </>
  ),
  cvs: (
    <>
      <path className="art-fill" d="M84 8h56v80H84z" />
      <path d="M94 22h20M94 36h36M94 48h36M94 60h24" />
      <g className="art-move [--to:translate(-14px,-6px)]">
        <path className="art-fill" d="M134 50h36v36h-36z" />
        <path className="art-draw [--r0:0]" pathLength={1} d="M143 68l7 7 12-14" />
      </g>
    </>
  ),
  interviews: (
    <>
      <path className="art-fill" d="M66 14h74v38H94l-12 12V52H66z" />
      <path d="M78 27h50M78 38h32" />
      <g className="art-move [--to:translate(0,-10px)]">
        <path className="art-fill" d="M112 50h64v34h-8v11l-12-11h-44z" />
        <path d="M124 67h.1M144 67h.1M163 67h.1" strokeWidth={4} />
      </g>
    </>
  ),
  'finding-jobs': (
    <>
      <path className="art-fill" d="M78 8h84v22H78zM78 66h84v22H78z" />
      <path d="M90 19h36M90 77h44" />
      <g className="art-move [--to:translate(20px,0)]">
        <path className="art-fill" d="M78 37h84v22H78z" />
        <path d="M90 48h30M140 48l5 5 9-11" />
      </g>
    </>
  ),
  companies: (
    <>
      <path className="art-fill" d="M72 32h36v56H72zM108 10h42v78h-42z" />
      <path d="M82 44h16M82 56h16M82 68h16M119 24h20M119 38h20M119 52h20M119 66h20M60 88h120" />
      <g className="art-move [--to:translate(-44px,-22px)]">
        <circle className="art-fill" cx={162} cy={54} r={17} />
        <path d="M174 66l14 14" />
      </g>
    </>
  ),
  'following-up': (
    <>
      <circle className="art-fill" cx={120} cy={48} r={38} />
      <path d="M120 16v5M120 75v5M88 48h5M147 48h5" />
      <path d="M120 48l15 9" />
      <path className="art-move [--o:50%_100%] [--to:rotate(270deg)]" d="M120 48V26" />
    </>
  ),
  pay: (
    <>
      <path className="art-fill" d="M74 70v12c0 5 12 9 26 9s26-4 26-9V70" />
      <ellipse className="art-fill" cx={100} cy={70} rx={26} ry={9} />
      <path className="art-fill" d="M74 56v14c0 5 12 9 26 9s26-4 26-9V56" />
      <ellipse className="art-fill" cx={100} cy={56} rx={26} ry={9} />
      <g className="art-move [--to:translate(-44px,16px)]">
        <path className="art-fill" d="M118 26v12c0 5 12 9 26 9s26-4 26-9V26" />
        <ellipse className="art-fill" cx={144} cy={26} rx={26} ry={9} />
      </g>
    </>
  ),
  profiles: (
    <>
      <path className="art-fill" d="M64 16h112v66H64z" />
      <path className="art-fill" d="M78 30h28v36H78z" />
      <circle cx={92} cy={42} r={6} />
      <path d="M82 66c0-14 20-14 20 0M118 34h26M118 48h20" />
      <path className="art-draw [--r0:.6]" pathLength={1} d="M118 62h46" />
    </>
  ),
  'reaching-out': (
    <>
      <path className="art-draw" pathLength={1} d="M52 84c26 4 44-6 56-26" />
      <g className="art-move [--to:translate(22px,-12px)]">
        <path className="art-fill" d="M84 48l74-30-24 62-18-22z" />
        <path d="M158 18l-42 40v20l10-9" />
      </g>
    </>
  ),
  portfolio: (
    <>
      <path className="art-fill" d="M62 12h116v74H62z" />
      <path d="M62 26h116M70 19h.1M77 19h.1M84 19h.1M130 40h36M130 52h36M130 64h22" />
      <path className="art-fill" d="M74 38h44v36H74z" />
      <path className="art-move [--o:50%_100%] [--to:translate(0,-4px)_scale(1.06)]" d="M78 70l12-16 8 9 6-6 10 13z" />
    </>
  ),
  learning: (
    <>
      <path className="art-fill" d="M120 24c-14-9-34-10-50-6v58c16-4 36-3 50 6zM120 24c14-9 34-10 50-6v58c-16-4-36-3-50 6z" />
      <path d="M82 34c9-1 18 0 26 3M82 47c9-1 18 0 26 3M158 47c-9-1-18 0-26 3" />
      <path className="art-fill art-move [--o:0_50%] [--to:scaleX(-1)]" d="M120 24c10-7 22-9 36-8v57c-14-1-26 1-36 9z" />
    </>
  ),
  organised: (
    <>
      <path className="art-fill" d="M76 18h88v70H76z" />
      <path d="M76 36h88M96 10v14M144 10v14M90 50h6M108 50h6M126 50h6M144 50h6M90 63h6M108 63h6M126 63h6M144 63h6M90 76h6M108 76h6M126 76h6" />
      <path className="art-move [--to:translate(36px,13px)]" d="M85 43h16v13H85z" />
    </>
  ),
  coding: (
    <>
      <path className="art-fill" d="M64 12h112v74H64z" />
      <path d="M64 28h112M72 20h.1M79 20h.1M86 20h.1M78 44l10 9-10 9" />
      <path className="art-draw" pathLength={1} d="M98 62h44" />
      <path className="art-move [--to:translate(48px,0)]" d="M98 48v14" strokeWidth={4} />
    </>
  ),
  safety: (
    <>
      <path className="art-fill" d="M120 6l38 13v26c0 22-16 36-38 45-22-9-38-23-38-45V19z" />
      <path d="M103 46l12 13 23-26" opacity={0.3} />
      <path className="art-draw" pathLength={1} d="M103 46l12 13 23-26" />
    </>
  ),
  freelance: (
    <>
      <g className="art-move [--to:translate(0,-12px)]">
        <path className="art-fill" d="M92 88V22h56v66z" />
        <path d="M102 34h20M102 45h36M102 56h36" />
      </g>
      <path className="art-fill" d="M74 64h92v24H74z" />
      <path d="M84 64h72M150 77h6" />
    </>
  ),
};

/** `playing`: shown on ink with its move already made, as at the top of a category's page. */
export function SkillArt({ category, playing = false, className }: { category: SkillCategory; playing?: boolean; className?: string }) {
  return (
    <div aria-hidden data-art={category} className={cn('skill-art', playing && 'is-playing', className)}>
      <svg viewBox="0 0 240 96">{DRAWINGS[category]}</svg>
    </div>
  );
}
