# Turns screenshots/frames/*.png into one animated WebP and a contact strip.
import glob, sys
from PIL import Image
f = sorted(glob.glob('../screenshots/frames/*.png')); ims = [Image.open(x).convert('RGB') for x in f]
hold = [42] * len(ims); hold[0] = 700; hold[44] = 900; hold[64] = 900; hold[-1] = 1200
ims[0].save('../screenshots/final/90-returning-tide-sequence.webp', save_all=True, append_images=ims[1:], duration=hold, loop=0, quality=80, method=4)
pick = [0, 9, 16, 24, 34, 44, 64, 82, 98, len(ims) - 1]; w = 480; t = [ims[i].resize((w, round(w * ims[i].height / ims[i].width)), Image.LANCZOS) for i in pick]; s = Image.new('RGB', (5 * w, 2 * t[0].height)); [s.paste(im, ((k % 5) * w, (k // 5) * t[0].height)) for k, im in enumerate(t)]; s.save('../screenshots/final/91-returning-tide-strip.png'); print(len(ims), 'frames')
