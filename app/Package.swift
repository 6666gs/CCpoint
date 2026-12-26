// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "CCpointControl",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "ControlCore"),
        .executableTarget(name: "CCpointControl", dependencies: ["ControlCore"]),
        .testTarget(name: "ControlCoreTests", dependencies: ["ControlCore"]),
        .testTarget(name: "CCpointControlTests", dependencies: ["CCpointControl", "ControlCore"]),
    ]
)
