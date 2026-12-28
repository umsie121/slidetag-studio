# Photo posterization plan

## Current state

Photos can be cropped, zoomed and adjusted for brightness, contrast and saturation per frame. Photo mode uses serpentine
Floyd-Steinberg error diffusion; Poster mode smooths the source with an adjustable blur and maps without error diffusion. The photo area is 240 x 200
with the film frame or 240 x 240 without it. Both modes map against six
panel inks: black, white, yellow, red, blue and green. `js/protocol.js` holds the device codes and approximate preview
colors; they are not a guarantee of how a physical panel will look.

`fit()` in `js/render.js` adjusts its run penalty and may despeckle the result to meet the current 19,500-byte slot
budget. The preview represents the resulting ink indices, not the pre-fit image. Preserve this guarantee and the crisp
film/ink layer. Other templates and custom or Claude-generated frames must retain their current defaults.

## Incremental work

1. **Adjustable texture:** Consider dither strength for Photo and evaluate whether edge-preserving smoothing improves
   on Poster's box blur. Avoid adding controls until their effect can be seen clearly at 240 pixels.
2. **Evaluate color matching:** Compare existing RGB-distance matching with a perceptual alternative such as CIE Lab on
   portraits, landscapes, gradients and saturated colors. Assess actual tag output as well as the approximate preview;
   change defaults only if it reliably improves results. Consider presets after comparing real photos.

## Acceptance checks

- Each output pixel uses one of the six device codes; the displayed preview exactly reflects the fitted indices sent.
- Crop, film borders, adjustments, reset, per-frame persistence and pre-existing frames work in both modes.
- Test neutral and extreme adjustment values, transparent inputs, image edges, and outputs that exceed the size budget.
  Keep the existing clear failure path if a slide cannot fit.
- Exercise the editor in Chrome and send representative images to a physical tag. Compare gradients, skin tones,
  edges, flat areas and file size; document any preview-versus-panel differences. Keep photo processing in the browser.

## References

- [SlideTag protocol reference](https://github.com/LamsokLee/esp-slidetag/blob/main/docs/TECHNICAL.md) documents the
  resolution and ink codes.
- [Independent photo editor](https://github.com/zakx/kodak-slidetag-image-writer) offers framing, color controls and
  a choice between dithering and nearest-color mapping.
