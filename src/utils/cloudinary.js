const CLOUD_NAME = "dfrahr94d";  // ← paste your Cloudinary cloud name here
const UPLOAD_PRESET = "veil_upload";   // ← must match what you created in Step 4

// Upload a File object (video or image picked from device)
export async function uploadFile(file, onProgress) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", UPLOAD_PRESET);
  formData.append("folder", "veil");

  const resourceType = file.type.startsWith("video") ? "video" : "image";

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${resourceType}/upload`
    );
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const res = JSON.parse(xhr.responseText);
        if (res.secure_url) resolve(res.secure_url);
        else reject(new Error("Cloudinary error: " + JSON.stringify(res)));
      } catch {
        reject(new Error("Bad response from Cloudinary"));
      }
    };
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(formData);
  });
}

// Upload a base64 screenshot (from webcam)
export async function uploadBase64(base64String, onProgress) {
  const formData = new FormData();
  formData.append("file", base64String);
  formData.append("upload_preset", UPLOAD_PRESET);
  formData.append("folder", "veil/snaps");

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`
    );
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const res = JSON.parse(xhr.responseText);
        if (res.secure_url) resolve(res.secure_url);
        else reject(new Error("Cloudinary error"));
      } catch {
        reject(new Error("Bad response"));
      }
    };
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.send(formData);
  });
}