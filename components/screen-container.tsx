import { Platform, View, type ViewProps } from "react-native";
import { SafeAreaView, useSafeAreaInsets, type Edge } from "react-native-safe-area-context";

import { cn } from "@/lib/utils";

const WEB_MIN_TOP_PADDING = 16;
/** One centred column on wide screens (desktop web, tablets); phones are narrower and unchanged. */
export const MAX_CONTENT_WIDTH = 640;

export interface ScreenContainerProps extends ViewProps {
  /**
   * SafeArea edges to apply. Defaults to ["top", "left", "right"].
   * Bottom is typically handled by Tab Bar.
   */
  edges?: Edge[];
  /**
   * Tailwind className for the content area.
   */
  className?: string;
  /**
   * Additional className for the outer container (background layer).
   */
  containerClassName?: string;
  /**
   * Additional className for the SafeAreaView (content layer).
   */
  safeAreaClassName?: string;
}

/**
 * A container component that properly handles SafeArea and background colors.
 *
 * The outer View extends to full screen (including status bar area) with the background color,
 * while the inner SafeAreaView ensures content is within safe bounds.
 *
 * Usage:
 * ```tsx
 * <ScreenContainer className="p-4">
 *   <Text className="text-2xl font-bold text-foreground">
 *     Welcome
 *   </Text>
 * </ScreenContainer>
 * ```
 */
export function ScreenContainer({
  children,
  edges = ["top", "left", "right"],
  className,
  containerClassName,
  safeAreaClassName,
  style,
  ...props
}: ScreenContainerProps) {
  const insets = useSafeAreaInsets();
  // A browser reports a 0 top inset, which put the header flush against a phone's status bar.
  // On web, own the top edge and never pad it less than 16px.
  const webTop = Platform.OS === "web" && edges.includes("top");
  const safeEdges = webTop ? edges.filter((edge) => edge !== "top") : edges;
  return (
    <View
      className={cn(
        "flex-1",
        "bg-background",
        containerClassName
      )}
      {...props}
    >
      <SafeAreaView
        edges={safeEdges}
        className={safeAreaClassName}
        // Uniwind styles React Native's own components only; SafeAreaView comes from a library,
        // so a className here is dropped on Android and the screen collapsed to zero height.
        style={[{ flex: 1 }, webTop ? { paddingTop: Math.max(insets.top, WEB_MIN_TOP_PADDING) } : null, style]}
      >
        <View
          className={cn("flex-1", className)}
          style={{ width: "100%", maxWidth: MAX_CONTENT_WIDTH, alignSelf: "center" }}
        >
          {children}
        </View>
      </SafeAreaView>
    </View>
  );
}
