package dev.tidal.scultaviewer;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

public final class PreviewProvider extends ContentProvider {
    static final Uri ROOT = Uri.parse("content://dev.tidal.scultaviewer.preview/");

    static File create(Context context, byte[] png) throws IOException {
        File directory = new File(context.getCacheDir(), "previews");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot create cache");
        File[] previous = directory.listFiles();
        if (previous != null) {
            long cutoff = System.currentTimeMillis() - 86400000;
            for (File file : previous) {
                if (file.lastModified() < cutoff) file.delete();
            }
        }
        File file = File.createTempFile("preview-", ".png", directory);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(png);
        } catch (IOException error) {
            file.delete();
            throw error;
        }
        return file;
    }

    private File resolve(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (uri.getPathSegments().size() != 1 || name == null || !name.matches("preview-[\\w-]+\\.png")) {
            throw new FileNotFoundException();
        }
        File file = new File(new File(getContext().getCacheDir(), "previews"), name);
        if (!file.isFile()) throw new FileNotFoundException();
        return file;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/png"; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(resolve(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        String[] columns = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(columns);
        try {
            File file = resolve(uri);
            MatrixCursor.RowBuilder row = cursor.newRow();
            for (String column : columns) {
                if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add("Sculta preview.png");
                else if (OpenableColumns.SIZE.equals(column)) row.add(file.length());
                else row.add(null);
            }
        } catch (FileNotFoundException ignored) {}
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException(); }
}
