import React, { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'

export interface FileItem {
  filename: string;
  url: string;
  /**
   * Load `url` as an OME-Zarr store. Unset, a store is still recognised by a
   * `.zarr` path segment; set it for stores whose URL has none.
   */
  zarr?: boolean;
  /** The store's zarr format, when a probe already found it. */
  zarrVersion?: 2 | 3;
  /** Colormap to load the volume with (every channel, for a zarr store). */
  colormap?: string;
  /**
   * Part of a zarr store to load, as `region=` writes it
   * (`x0:x1,y0:y1,z0:z1` in level 0 voxels). Unset: the whole store.
   */
  region?: string;
}

interface FileListProps {
  endpoint: string;
  onFileSelect: (file: FileItem) => void;
  emptyMessage?: string;
}

export const FileList: React.FC<FileListProps> = ({ 
  endpoint, 
  onFileSelect,
  emptyMessage = "No files available."
}) => {
  const [files, setFiles] = useState<FileItem[]>([])
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string>('')

  useEffect(() => {
    // Define an async function to fetch file list
    const fetchFiles = async () => {
      setLoading(true)
      try {
        const response = await fetch(endpoint)
        console.log(`Fetching from ${endpoint}:`, response)
        if (!response.ok) {
          throw new Error(`HTTP error! Status: ${response.status}`)
        }
        const data: FileItem[] = await response.json()
        console.log(`Files from ${endpoint}:`, data)
        setFiles(data)
      } catch (err: unknown) {
        console.error(`Error fetching files from ${endpoint}:`, err)
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    }

    fetchFiles()
  }, [endpoint])

  return (
    <div>
      {loading && <p>Loading List...</p>}
      {error && <p style={{ color: 'red' }}>Error: {error}</p>}
      {!loading && !error && (files.length > 0 ? (
        <ul className="space-y-1">
          {files.map((file, index) => (
            <li
              key={index}
              className="cursor-pointer px-3 py-2 rounded-md text-sm hover:bg-accent hover:text-accent-foreground transition-colors"
              onClick={() => onFileSelect(file)}
            >
              {file.filename}
              {file.zarr && (
                <Badge variant="outline" className="ml-2 align-middle">
                  zarr
                </Badge>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>{emptyMessage}</p>
      ))}
    </div>
  )
}

export default FileList