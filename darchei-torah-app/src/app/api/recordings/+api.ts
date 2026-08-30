import { driveErrorCode, listRecordingFiles } from '@/lib/server/google-drive';

export async function GET() {
	try {
		const files = await listRecordingFiles();

		return Response.json({
			recordings: files.map((file) => ({
				id: file.id,
				name: file.name,
				mimeType: file.mimeType,
				size: file.size ? Number(file.size) : null,
				createdTime: file.createdTime ?? null,
				modifiedTime: file.modifiedTime ?? null,
				streamUrl: `/api/recordings/${encodeURIComponent(file.id!)}`,
			})),
		});
	} catch (error) {
		console.error('Unable to list Drive recordings:', driveErrorCode(error));
		return Response.json({ error: 'Unable to load recordings', code: driveErrorCode(error) }, { status: 500 });
	}
}
