import { ChangeEvent, useRef, useState } from "react";
import { Member } from "@/types/member";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { GalleryImage } from "@/types/gallery";
import { AuthenticatedImage } from "@/components/ui/AuthenticatedImage";
import { Button } from "@/components/ui/button";
import { ImagePlus } from "lucide-react";
import { ApiError } from "@/services/api";
import { getQuotaBucket, quotaToastKey } from "@/lib/quotaError";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { getBaseName } from "@/utils/attachmentUtils";
import { ImageLightbox } from "./ImageLightbox";
import { PanelSection } from "./PanelSection";
import { ImageSheet } from "@/components/view/gallery-view/ImageSheet";

type Props = {
  member: Member;
  /** Offer uploading photos. */
  canAdd?: boolean;
};

export const MemberPhotos = ({ member, canAdd = false }: Props) => {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.edit-mode" });
  const { galleryImages, addGalleryImage } = useGalleryStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [viewingImageId, setViewingImageId] = useState<string | null>(null);
  const [faceTagQueue, setFaceTagQueue] = useState<GalleryImage[]>([]);

  const linkedImages = galleryImages.filter((img) =>
    img.linkedMemberIds.includes(member.id),
  );

  const handleUpload = () => fileInputRef.current?.click();

  const uploadFile = async (file: File) => {
    // The file streams to the backend as multipart form-data — it is never read
    // into a base64 data URL here. Resizing/normalization happens server-side.
    try {
      const imageId = await addGalleryImage({
        file,
        title: getBaseName(file.name),
        description: null,
        linkedMemberIds: [member.id],
      });
      toast.success(t("toast-success-photo-upload"));
      return imageId;
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 413) {
        const bucket = getQuotaBucket(err.message);
        if (bucket) {
          toast.error(t(quotaToastKey(bucket)));
        } else {
          toast.error(t("toast-error-image-too-large"));
        }
      } else if (err instanceof ApiError && err.status === 400) {
        toast.error(t("toast-error-image-unsupported"));
      } else {
        toast.error(t("toast-error-photo-upload"));
      }
      return undefined;
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) =>
      f.type.startsWith("image/"),
    );
    e.target.value = "";
    const imageIds = await Promise.all(files.map(uploadFile));
    const imagesById = new Map(
      useGalleryStore
        .getState()
        .galleryImages.map((image) => [image.id, image]),
    );
    const uploadedImages = imageIds.flatMap((imageId) => {
      const image = imageId ? imagesById.get(imageId) : undefined;
      return image ? [image] : [];
    });
    setFaceTagQueue((queue) => [...queue, ...uploadedImages]);
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />
      <PanelSection
        title={t("photos-field")}
        count={linkedImages.length}
        actions={
          canAdd && (
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={handleUpload}
            >
              <ImagePlus />
              {t("photos-add")}
            </Button>
          )
        }
      >
        {linkedImages.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
            {linkedImages.map((image) => (
              <button
                key={image.id}
                type="button"
                aria-label={image.title || t("photos-field")}
                className="group/photo relative aspect-square cursor-pointer overflow-hidden rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => setViewingImageId(image.id)}
              >
                <AuthenticatedImage
                  src={image.imageData}
                  alt=""
                  className="size-full object-cover transition-opacity group-hover/photo:opacity-90"
                />
                {image.title && (
                  <span className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/70 to-transparent px-2 pt-4 pb-1.5 text-left text-[11px] font-semibold text-white">
                    {image.title}
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("photos-empty")}</p>
        )}
      </PanelSection>
      {viewingImageId &&
        linkedImages.some((image) => image.id === viewingImageId) && (
          <ImageLightbox
            images={linkedImages}
            startIndex={linkedImages.findIndex(
              (image) => image.id === viewingImageId,
            )}
            onClose={() => setViewingImageId(null)}
          />
        )}
      {faceTagQueue[0] && (
        <ImageSheet
          isOpen
          // Only ever drop this photo: closing may be reported twice.
          onClose={() =>
            setFaceTagQueue((queue) =>
              queue.filter((image) => image.id !== faceTagQueue[0].id),
            )
          }
          image={faceTagQueue[0]}
          initialTagMode
        />
      )}
    </>
  );
};
