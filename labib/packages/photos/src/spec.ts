/** The `generate_photo` tool as an agent reads it. */
import { z } from 'zod';
import { PHOTO_CALL_LIMITS, PHOTO_SHAPES } from '@appubot/protocol';

export const PHOTO_TOOL = 'generate_photo';

export const GENERATE_PHOTO = {
  description: 'Make a photo or picture from words, or a new one from pictures you have (change a product shot, put a logo on a scene). Each photo counts: it comes off the photos in the user\'s Labib plan, or costs them a little on their own key, so make what they asked for, not extra tries. The finished photo shows in the chat by itself and is saved in your outbox: don\'t send it again. The words and pictures you give go to that service: leave out anything private the photo doesn\'t need.',
  input: z.object({
    prompt: z.string().min(1).max(PHOTO_CALL_LIMITS.promptChars).describe('What the photo shows, in detail: subject, setting, light, style, and any words to appear in it, quoted exactly (Arabic too). With pictures, say what to do with each ("the bag of the first picture on the table of the second")'),
    shape: z.enum(PHOTO_SHAPES).optional().describe('Width to height: 1:1 for a post, 9:16 for a story, 16:9 for a banner. Leave out for the model\'s own'),
    pictures: z.array(z.string()).max(PHOTO_CALL_LIMITS.pictures).optional().describe('Absolute paths of pictures to work from (PNG, JPEG or WebP), such as one the user sent, in your inbox'),
    count: z.number().int().min(1).max(PHOTO_CALL_LIMITS.count).optional().describe('How many versions (default 1); more only when the user asks for choices'),
    name: z.string().max(80).optional().describe('A short file name, without an extension'),
    caption: z.string().max(500).optional().describe('A line under the photo, in the user\'s language'),
  }),
} as const;
