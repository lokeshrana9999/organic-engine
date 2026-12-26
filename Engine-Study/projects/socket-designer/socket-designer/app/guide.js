// Guided review: six short steps. Each sets up the view and says what to look at.
export const STEPS = [
  {
    title: 'The part',
    text: 'A curved panel sits on top. The blue adapter leaves the panel hole and joins the tube below. Blue is the inside of the passage; grey is the outside.',
    async setup(app) { await app.fixture('round'); app.only([]); app.section(false); app.view('iso'); },
  },
  {
    title: 'Is it open?',
    text: 'The part is cut lengthwise. The probe line runs from above the hole to the outlet, and each cross-section must close around it. The Checks tab lists area and clearance.',
    async setup(app) { await app.fixture('round'); app.only(['probe']); app.section(true); app.view('cutaway'); app.tab('checks'); },
  },
  {
    title: '47 samples meet 64',
    text: 'The hole and tube have different vertex counts. Orange loops are where columns are added. Pink dots mark the redirected vertices, kept away from the tight fillet.',
    async setup(app) { await app.fixture('oblique'); app.only(['flow', 'transition', 'extraordinary', 'seams']); app.section(false); app.view('under', 'adapter'); app.tab('map'); },
  },
  {
    title: 'Flex the panel',
    text: 'The panel is pushed by 2 mm and rocked by 3°. The pinned perimeter and the held ring do not move; the tube between them takes up the motion. Check the drift under Fixed regions.',
    async setup(app) { await app.fixture('round'); app.only(['anchors']); app.section(false); app.view('front'); app.edit({ 'flex.amplitude': 2, 'flex.rockDeg': 3 }); app.tab('checks'); },
  },
  {
    title: 'A request that cannot work',
    text: 'The adapter is asked to be 1 mm long. The core refuses and says why. The mesh on screen is the last valid one, and the failed value stays in the field so you can change it.',
    async setup(app) { await app.fixture('round'); app.only([]); app.section(false); app.view('iso'); app.edit({ length: 1 }); app.tab('result'); },
  },
  {
    title: 'A closed passage that looks fine',
    text: 'From outside this part looks like any other. The cut shows a sheet across the passage. An exterior check misses it; the probe does not. Use the repair button to remove it.',
    async setup(app) { await app.lidCase(); app.tab('result'); },
  },
];
