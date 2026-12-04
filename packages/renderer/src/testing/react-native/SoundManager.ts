// Stands in for `react-native/Libraries/Components/Sound/SoundManager` under vitest (vitest.config.ts).
const SoundManager = {
  touchSounds: 0,
  playTouchSound(): void {
    SoundManager.touchSounds++;
  },
};
export default SoundManager;
