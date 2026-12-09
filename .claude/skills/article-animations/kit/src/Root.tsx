import React from 'react';
import {Composition, Still} from 'remotion';
import {CoverStill, Figure, article, timingOf} from './kit/Figure';
import {FPS} from './kit/motion';

// Every figure renders twice: `<id>` (light) and `<id>-dark`. The cover is a pair of stills.
// Composition size is 1920x1080; render at --scale=0.8333333333333334 for 1600x900.
export const Root: React.FC = () => (
  <>
    {(['light', 'dark'] as const).flatMap((theme) =>
      article.figures.map((f) => (
        <Composition key={`${f.id}-${theme}`} id={theme === 'dark' ? `${f.id}-dark` : f.id} component={Figure} width={1920} height={1080} fps={FPS}
          durationInFrames={Math.round(timingOf(f).total * FPS)} defaultProps={{id: f.id, theme}} />
      ))
    )}
    {article.cover && (
      <>
        <Still id="cover" component={CoverStill} width={1920} height={1080} defaultProps={{theme: 'light' as const}} />
        <Still id="cover-dark" component={CoverStill} width={1920} height={1080} defaultProps={{theme: 'dark' as const}} />
      </>
    )}
  </>
);
