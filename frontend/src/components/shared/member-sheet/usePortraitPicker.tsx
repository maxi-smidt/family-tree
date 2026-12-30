import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { fetchMediaObjectUrl } from "@/hooks/useMediaUrl";
import { getQuotaBucket, quotaToastKey } from "@/lib/quotaError";
import { ApiError } from "@/services/api";
import type { GalleryImage } from "@/types/gallery";
import { GalleryPickerDialog } from "./dialog/GalleryPickerDialog";
import { ImageCropDialog } from "./dialog/ImageCropDialog";

interface PortraitPicker {
  /** Whether photos in the gallery show this person. */
  hasGalleryImages: boolean;
  chooseFile: () => void;
  chooseFromGallery: () => void;
  /** The file input and dialogs; render it once, anywhere. */
  dialogs: ReactNode;
}

/** Choosing a person's portrait: from a file or the gallery, then cropping. */
export function usePortraitPicker(
  memberId: string,
  onPick: (imageData: string) => void,
  onCancel?: () => void,
): PortraitPicker {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.edit-mode" });
  const galleryImages = useGalleryStore((s) => s.galleryImages);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);

  const linkedImages = useMemo(
    () =>
      galleryImages.filter((image) => image.linkedMemberIds.includes(memberId)),
    [galleryImages, memberId],
  );

  // React has no event for closing the file dialog without a choice.
  useEffect(() => {
    const input = fileInputRef.current;
    if (!input || !onCancel) return;
    input.addEventListener("cancel", onCancel);
    return () => input.removeEventListener("cancel", onCancel);
  }, [onCancel]);

  const fail = () => {
    toast.error(t("toast-error-file"));
    onCancel?.();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => setSelectedImage(reader.result as string);
    reader.onerror = fail;
    reader.readAsDataURL(file);
  };

  const handleGalleryImage = async (image: GalleryImage) => {
    setGalleryOpen(false);
    try {
      setSelectedImage(await fetchMediaObjectUrl(image.imageData));
    } catch {
      fail();
    }
  };

  // Only gallery images are blob: URLs (a file is read as a data: URL), and
  // only those need releasing once the crop dialog is done with them.
  const releaseSelectedImage = () => {
    if (selectedImage?.startsWith("blob:")) URL.revokeObjectURL(selectedImage);
    setSelectedImage(null);
  };

  return {
    hasGalleryImages: linkedImages.length > 0,
    chooseFile: () => fileInputRef.current?.click(),
    chooseFromGallery: () => setGalleryOpen(true),
    dialogs: (
      <>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <ImageCropDialog
          isOpen={!!selectedImage}
          imageData={selectedImage}
          onConfirm={(imageData) => {
            onPick(imageData);
            releaseSelectedImage();
          }}
          onCancel={() => {
            releaseSelectedImage();
            onCancel?.();
          }}
        />
        <GalleryPickerDialog
          isOpen={galleryOpen}
          images={linkedImages}
          onSelect={(image) => void handleGalleryImage(image)}
          onClose={() => {
            setGalleryOpen(false);
            onCancel?.();
          }}
        />
      </>
    ),
  };
}

/** What to tell people when a person with a new portrait couldn't be saved. */
export function useMemberSaveErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.edit-mode" });
  return useCallback(
    (error) => {
      if (error instanceof ApiError && error.status === 413) {
        const bucket = getQuotaBucket(error.message);
        return bucket
          ? t(quotaToastKey(bucket))
          : t("toast-error-image-too-large");
      }
      if (error instanceof ApiError && error.status === 400)
        return t("toast-error-image-unsupported");
      return t("toast-error-save");
    },
    [t],
  );
}
