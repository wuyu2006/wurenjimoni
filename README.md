# 无人机模拟器 wurenjimoni

网页端无人机飞行模拟（Drone Simulator），打开就能飞。

在线体验：https://wuyu2006.github.io/wurenjimoni/

原为 guxiang 项目中的 neo 场景，现独立成仓。

## 联机大厅

首页为联机大厅：填写昵称后可查看房间列表、输入房间号加入，或创建房间（设置房间号、名称、简介、人数上限，并可勾选是否开启拟真模式）。

- 房间内会实时显示队友的无人机位置、朝向与距离标签，并支持房间聊天。
- 拟真模式在创建房间时设定（开启后模拟操控延迟、图传遮挡与断联），进入房间后全员统一且不可更改；退出房间后恢复本机原先的拟真设置。
- 仍可点击「单机飞行」进入原有的单机模拟，原有功能不受影响。
- 联机服务器：`wss://wuyu-game-server-production.up.railway.app`（源码：https://github.com/wuyu200666/wuyu-game-server）。
- 服务器启用了 Origin 白名单与握手签名校验，仅官方页面（https://wuyu2006.github.io）可接入。
