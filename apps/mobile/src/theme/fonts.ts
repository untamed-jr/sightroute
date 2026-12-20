// One import per weight, so only these four of Inter's eighteen files are bundled.
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { Inter_800ExtraBold } from '@expo-google-fonts/inter/800ExtraBold';

import { fonts } from './tokens';

/** The Inter weights the app uses, keyed by the family names in `fonts`, for `useFonts`. */
export const FONT_SOURCES: Record<(typeof fonts)[keyof typeof fonts], number> = {
  [fonts.regular]: Inter_400Regular,
  [fonts.semibold]: Inter_600SemiBold,
  [fonts.bold]: Inter_700Bold,
  [fonts.extrabold]: Inter_800ExtraBold,
};
