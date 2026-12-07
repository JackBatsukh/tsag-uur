import type { SVGProps } from "react";

import { SpriteIcon } from "@/components/sprite-icon";

type IconProps = Omit<SVGProps<SVGSVGElement>, "children" | "name">;

export const BrandMark = (props: IconProps) => <SpriteIcon name="brand" {...props} />;
