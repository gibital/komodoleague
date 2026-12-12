const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Store profiles omit internal replay viewers and their extra textures.
if (process.env.KOMODO_OMIT_ART_STUDIES === '1') {
  const placeholder = path.join(__dirname, 'src', 'ReleaseStudyPlaceholder.tsx');
  // The player creature is included in lean builds. The explicitly selected
  // internal playtest also retains the additional research viewers.
  const buildProfile = process.env.EAS_BUILD_PROFILE;
  const offlinePaperWeb = process.env.KOMODO_OFFLINE_PAPER_WEB === '1';
  if (offlinePaperWeb && process.env.EXPO_PUBLIC_LOCAL_V3_REPLAY === '1') throw new Error('Offline paper web cannot enable local v3 replay');
  const internalProfile = ['evolution-playtest','v3-paper-playtest','hosted-v3-playtest'].includes(buildProfile);
  const paperStoreCandidate = ['dapp-store-v3-paper','app-store-v3-paper'].includes(buildProfile);
  const includeGrowth = process.env.KOMODO_INCLUDE_EVOLUTION_STUDY === '1' && (!buildProfile || internalProfile);
  // The three-material atlas and shader must be selected together. Restrict
  // this substitution to the explicit internal profile, even if a store
  // build inherits the flag from its environment.
  const threeSkin = internalProfile && process.env.KOMODO_PLAYTEST_THREE_SKIN === '1';
  const tallSail = threeSkin && process.env.KOMODO_PLAYTEST_TALL_SAIL === '1';
  const copperPhenotype = threeSkin && !tallSail && ['1','2'].includes(process.env.KOMODO_PLAYTEST_COPPER);
  const dualCopper = copperPhenotype && process.env.KOMODO_PLAYTEST_COPPER === '2';
  const garnetStudy = dualCopper && process.env.KOMODO_PLAYTEST_GARNET === '1';
  const oceanStudy = dualCopper && process.env.KOMODO_PLAYTEST_OCEAN === '1';
  if (garnetStudy && oceanStudy) throw new Error('Select only one experimental phenotype');
  const growthStudies = includeGrowth
    ? new Set()
    : new Set(['./RecordedShapeStudy', './CinematicJourneyStudy']);
  const replacements = new Map([
    [path.join(__dirname, 'App.tsx'), new Set(['./src/ResearchRecoveryEntries', './src/SharedPaperBracket', ...(!includeGrowth ? ['./src/SyntheticHourlyJourney'] : [])])],
    [path.join(__dirname, 'src', 'PaperGrowthPreview.tsx'), growthStudies],
  ]);
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    // The internal paper playtest cannot open the development-only v3 panel.
    // Avoid bundling its archived renderer and art unless explicitly enabled.
    const omitLocalV3 = offlinePaperWeb && platform === 'web' || (internalProfile||paperStoreCandidate) && process.env.EXPO_PUBLIC_LOCAL_V3_REPLAY !== '1' || ['dapp-store','app-store'].includes(buildProfile);
    if (omitLocalV3 && context.originModulePath === path.join(__dirname, 'App.tsx') && ['./src/LocalV3GrowthReplay','./src/LocalV3History'].includes(moduleName)) return context.resolveRequest(context, placeholder, platform);
    const creatureCanvas = [path.join(__dirname, 'src', 'OrganicCrestCanvas.tsx'), path.join(__dirname, 'src', 'OrganicCrestCanvas.native.tsx')].includes(context.originModulePath);
    if (!includeGrowth && context.originModulePath === path.join(__dirname, 'App.tsx') && moduleName === './src/syntheticJourneyAvailability') return context.resolveRequest(context, path.join(__dirname, 'src', 'releaseSyntheticJourneyAvailability.ts'), platform);
    if (threeSkin && creatureCanvas && moduleName === './sailPatternShader') return context.resolveRequest(context, path.join(__dirname, 'src', tallSail ? 'pairedTallSailPlaytestShader.ts' : oceanStudy ? 'oceanPlaytestShader.ts' : garnetStudy ? 'garnetPlaytestShader.ts' : dualCopper ? 'copperDualPlaytestShader.ts' : copperPhenotype ? 'copperPlaytestShader.ts' : 'balancedPlaytestShader.ts'), platform);
    if (threeSkin && creatureCanvas && moduleName === '../assets/komodo-adaptive-skin-atlas-study.png') return context.resolveRequest(context, path.join(__dirname, 'assets', oceanStudy ? 'komodo-ocean-paired-atlas-study.png' : garnetStudy ? 'komodo-garnet-dual-atlas-study.png' : dualCopper ? 'komodo-copper-dual-atlas-study.png' : copperPhenotype ? 'komodo-copper-phenotype-atlas-study.png' : 'komodo-three-skin-atlas-study.png'), platform);
    if (tallSail && context.originModulePath === path.join(__dirname, 'src', 'MatureHistoryStudy.tsx') && moduleName === '../assets/komodo-sail-adult-atlas-study.png') return context.resolveRequest(context, path.join(__dirname, 'assets', 'komodo-paired-tall-sail-adult-atlas-study.png'), platform);
    if (tallSail && context.originModulePath === path.join(__dirname, 'src', 'MatureHistoryStudy.tsx') && moduleName === '../assets/komodo-sail-alternate-atlas-study.png') return context.resolveRequest(context, path.join(__dirname, 'assets', 'komodo-tall-sail-alternate-atlas-study.png'), platform);
    if (tallSail && context.originModulePath === path.join(__dirname, 'src', 'MatureHistoryStudy.tsx') && moduleName === '../assets/komodo-sail-distance-atlas-study.png') return context.resolveRequest(context, path.join(__dirname, 'assets', 'komodo-paired-tall-sail-distance-atlas-study.png'), platform);
    const omit = replacements.get(context.originModulePath)?.has(moduleName);
    const omitStrong = context.originModulePath === path.join(__dirname, 'src', 'OfflineOrganicReplay.tsx') && moduleName === './strongAnatomyAssets';
    // The default internal playtest uses the combined sail/copper creature.
    // Its muscular and vermilion comparison galleries are separate studies;
    // retain them only when explicitly requested by an internal researcher.
    const omitOptional = (!includeGrowth || (internalProfile && process.env.KOMODO_INCLUDE_ART_VARIANTS !== '1')) && moduleName === './optionalCreatureAssets' && [
      path.join(__dirname, 'src', 'MatureHistoryStudy.tsx'),
      path.join(__dirname, 'src', 'OrganicCrestCanvas.tsx'),
      path.join(__dirname, 'src', 'OrganicCrestCanvas.native.tsx'),
      path.join(__dirname, 'src', 'archivedPresentation', 'v1Renderer', 'src', 'MatureHistoryStudy.tsx'),
      path.join(__dirname, 'src', 'archivedPresentation', 'v1Renderer', 'src', 'OrganicCrestCanvas.tsx'),
      path.join(__dirname, 'src', 'archivedPresentation', 'v1Renderer', 'src', 'OrganicCrestCanvas.native.tsx'),
      ...['copperV1','copperSoftPreview'].flatMap(version => ['MatureHistoryStudy.tsx','OrganicCrestCanvas.tsx','OrganicCrestCanvas.native.tsx'].map(file => path.join(__dirname, 'src', 'archivedPresentation', version, 'src', file))),
    ].includes(context.originModulePath);
    const target = omitStrong ? path.join(__dirname, 'src', 'releaseStrongAnatomyAssets.ts') : omitOptional ? path.join(__dirname, 'src', 'releaseOptionalCreatureAssets.ts') : omit ? placeholder : moduleName;
    return context.resolveRequest(context, target, platform);
  };
}

// Resolve the 3D review and the candidate together. Even when the local
// flag is set, web and release bundles get only a null asset and stub.
const reviewEnabled = process.env.KOMODO_LOCAL_MESH === '1' && !process.env.EAS_BUILD_PROFILE &&
  !process.env.EAS_BUILD && process.env.KOMODO_OMIT_ART_STUDIES !== '1';
if (reviewEnabled && !config.resolver.assetExts.includes('glb')) config.resolver.assetExts.push('glb');
const previousResolver = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  if (context.originModulePath === path.join(__dirname, 'src', 'MatureHistoryStudy.tsx')) {
    const enabled = reviewEnabled && context.dev === true && (platform === 'android' || platform === 'ios');
    if (enabled && name === './meshPreviewAsset') {
      const body = process.env.KOMODO_MESH_BODY || 'candidate';
      if (!['candidate', 'pumice', 'fresco', 'mosaic'].includes(body)) throw Error('Unknown local Komodo');
      return context.resolveRequest(context, path.join(__dirname, '.mesh-preview', body + '.glb'), platform);
    }
    if (!enabled && name === './LeagueMesh') {
      return { type: 'sourceFile', filePath: path.join(__dirname, 'src', 'LeagueMesh.tsx') };
    }
  }
  return (previousResolver || context.resolveRequest)(context, name, platform);
};

module.exports = config;
