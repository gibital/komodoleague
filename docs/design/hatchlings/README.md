# Hatchling references

[Pumice](A034-pumice.jpg) · [Fresco](A064-fresco.jpg) · [Mosaic](A084-mosaic.jpg)

Use these three viewpoints and habitats to evaluate distinct starting identities. They are reference paintings. The app currently uses one rigged Sentinel model for 3D review.

## How the proposed draw works

1. Keep the same competitive starting conditions. A shared egg can conceal the individual until the first recorded observation.
2. Freeze the roster at registration close. Use the existing tournament and entry hash to assign art direction. Reserve camera angle, elevation, action and tail shape together, then specify compatible footing, habitat, color and markings. Use a stable version and store the assignment. Changes to the roster after the draw must not reroll existing entries.
3. Generate the complete scene before the reveal. Reject malformed anatomy, implausible ground contact, unearned ornaments and similar silhouettes. Compare the isolated animal and head direction as well as the whole scene so backgrounds cannot disguise duplicates. Reserve a new unused composition on rejection. Save the approved bytes, hash, prompt, model version and reference hashes. A prompt alone cannot reliably reproduce the picture.
4. For hourly play, produce an animal mask, a clean background and landmarks for the feet, joints, jaw, throat and tail. Keep the camera and ground contacts fixed. Apply the saved game signals to size, pattern, body proportions and trait strengths. Each illustration needs its own attachment coordinates. A flat picture alone cannot reveal an occluded leg or a new camera angle.
5. Use the opening image and the most recent approved image for major changes that need new anatomy. Check that a feature appears only after its recorded unlock. Store accepted versions with the matching observation. Keep rankings, portfolio state and NFT eligibility independent of art generation and review.

## What is verified

Run `node --test server/hatchling-composition.test.mjs`. The local planner produced 10,000 distinct instructions for a synthetic roster and repeated them in reverse input order. Its 41 horizontal bins, 11 elevation bins, six actions and four tail shapes allow 10,824 combinations. Adjacent bins may be visually indistinguishable. The test counts instructions, not rendered pictures. This is an offline prototype. The three study images were directed by hand from the supplied references.

The existing local image job store supports checkpoint records and limits. Connecting it to this draw, building the anatomy checks, generating masks, measuring acceptance rates, and retaining approved artwork through playback are still open. At 10,000 entries the opening draw alone needs 10,000 accepted renders. Rendering every observation independently would require 7.2 million images. Budget for retries and later portraits separately.

The next visual test should start from new hatchlings without matching adult references. Replay identical decisions on different hatchlings, then split the same hatchling between contrasting strategies. Review the pairs blind for identity retention, recognizable trading consequences and beauty at phone size.
