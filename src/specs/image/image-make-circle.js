// Crop Image to a Circle: the social group's Profile Picture Cropper with the round shape
// fixed (src/specs/social/image-resize.js does the work; this is only a preset).
import { preset } from '../util.js'
import { profilePictureCropper } from '../social/image-resize.js'

export const circleCrop = preset(profilePictureCropper, {
  fixed: { shape: 'circle' },
  output: { ...profilePictureCropper.output, suffix: '_circle' },
  notes: [
    'The result is a square PNG of 400 × 400 or 800 × 800 pixels with transparent corners around the circle.',
    'Use the crop position and zoom to put the face or subject in the middle.',
  ],
})
