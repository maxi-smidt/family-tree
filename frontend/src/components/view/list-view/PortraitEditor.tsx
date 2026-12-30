import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Images, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import {
  useMemberSaveErrorMessage,
  usePortraitPicker,
} from "@/components/shared/member-sheet/usePortraitPicker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import type { Member } from "@/types/member";

/** Takes the place of a portrait in the list while it is being changed. */
export default function PortraitEditor({
  member,
  onDone,
}: {
  member: Member;
  onDone: () => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.edit-mode" });
  const updateMemberPartial = useMemberStore((s) => s.updateMemberPartial);
  const errorMessage = useMemberSaveErrorMessage();
  const [menuOpen, setMenuOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const chosen = useRef(false);

  useEffect(() => {
    const { initialized, refreshGalleryImages } = useGalleryStore.getState();
    // Without the gallery there is still the upload.
    if (!initialized) refreshGalleryImages().catch(console.error);
  }, []);

  const save = async (imageData: string) => {
    setSaving(true);
    try {
      await updateMemberPartial(member.id, { imageData });
    } catch (error) {
      toast.error(errorMessage(error));
    }
    onDone();
  };

  const picker = usePortraitPicker(
    member.id,
    (imageData) => void save(imageData),
    onDone,
  );
  const choose = (open: () => void) => () => {
    chosen.current = true;
    open();
  };

  return (
    <>
      <DropdownMenu
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (!open && !chosen.current) onDone();
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("avatar-change")}
            className="relative rounded-full outline-none"
          >
            <MemberAvatar member={member} size="sm" />
            {saving && (
              <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white">
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={choose(picker.chooseFile)}>
            <Upload />
            {t("avatar-menu-upload")}
          </DropdownMenuItem>
          {picker.hasGalleryImages && (
            <DropdownMenuItem onSelect={choose(picker.chooseFromGallery)}>
              <Images />
              {t("avatar-menu-choose-gallery")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {picker.dialogs}
    </>
  );
}
