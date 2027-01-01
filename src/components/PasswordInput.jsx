import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/lib/LanguageContext";
import { cn } from "@/lib/utils";

export default function PasswordInput({ id, className, ...props }) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return <div className="relative">
    <Input {...props} id={id} type={visible ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn("pr-12", className)} />
    {/* Keeping focus in the box stops the phone keyboard from closing. */}
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => setVisible((current) => !current)}
      aria-label={t(visible ? "password.hide" : "password.show")}
      aria-controls={id}
      className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  </div>;
}
