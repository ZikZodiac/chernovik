import { tokens } from '@chernovik/tokens/tokens';

const titleLineHeight =
  tokens.type['body-small'].size * tokens.type['body-small'].lineHeight;
const excerptLineHeight =
  tokens.type['body-small'].size * tokens.type['body-small'].lineHeight;
const dateLineHeight =
  tokens.type.caption.size * tokens.type.caption.lineHeight;
const rowGap = tokens.space['space-1'];
const attachmentRowHeight = tokens.space['space-6'];

export const noteListExcerptMaxHeight = 2 * excerptLineHeight;
export const noteListRowHeight = Math.ceil(
  2 * tokens.space['space-3'] +
    titleLineHeight +
    rowGap +
    2 * excerptLineHeight +
    rowGap +
    attachmentRowHeight +
    rowGap +
    dateLineHeight +
    tokens.stroke.hairline,
);
