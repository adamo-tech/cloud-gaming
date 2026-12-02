import Adamo
import Foundation

// The decoder is opened before handoff and used by one video worker.
final class GameConnection: @unchecked Sendable {
    let session: Session
    let robot: String
    let audio: AudioReceiver
    let rumbles: AsyncThrowingStream<Rumble, Error>
    private let video: VideoReceiver

    init(session: Session, robot: String, screenWidth: UInt32, screenHeight: UInt32) throws {
        self.session = session
        self.robot = robot
        video = try session.videoReceiver(robot: robot, track: "screen")
        audio = try session.audioReceiver(robot: robot, track: "audio")
        rumbles = try session.rumble(robot: robot)
        try session.sendControl(
            robot: robot, channel: "json/display",
            message: ControlMessage(.object([
                "width": .unsigned(UInt64(screenWidth)),
                "height": .unsigned(UInt64(screenHeight)),
            ]))
        )
    }

    func receiveVideo(timeoutMilliseconds: UInt64) throws -> VideoFrame? {
        let frame = try video.receive(timeoutMilliseconds: timeoutMilliseconds)
        if frame == nil, try session.liveTokens(matching: "\(robot)/_direct/available").isEmpty {
            throw GameConnectionError.hostDisconnected
        }
        return frame
    }
}

enum GameConnectionError: LocalizedError {
    case missingHost
    case hostDisconnected

    var errorDescription: String? {
        switch self {
        case .missingHost: "The gaming PC did not identify itself."
        case .hostDisconnected: "The gaming PC stopped responding."
        }
    }
}
