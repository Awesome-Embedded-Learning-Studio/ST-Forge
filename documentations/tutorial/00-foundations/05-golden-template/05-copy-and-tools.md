---
title: 复制起步、自检脚本与调试配置
description: 从黄金模板复制出新工程的第一条命令，README 里写死的四步改动顺序，tools/check.sh 三步自检的真跑输出，.vscode/launch.json 每个字段的来路，以及板卡资料为什么单独立目录。
chapter: 0
order: 5
tags:
  - blue-pill
  - toolchain
difficulty: beginner
---

# 复制起步、自检脚本与调试配置

上一页咱们把 `main.c` 的二十四行走完，模板的代码就全部读完了。这一页咱们离开代码，接下来咱们把模板复制成一个新工程，看看复制完哪些地方归咱们动。然后咱们把模板带的自检脚本、调试配置和板卡资料挨个验一遍，笔者都在开发电脑上真跑过或者打开核对过。板上才能看到的现象，咱们照旧只写预期，等您把调试器接到开发板上，咱们再一起当场核对。

## 复制起步：新工程的第一条命令是 cp -r

模板为什么叫黄金模板？因为后面每一章的示例工程都从它复制起步。复制带走的是一整套验证过的骨架，交叉编译怎么配、程序怎么摆进内存、烧录调试怎么接，这些事一次配错就够您折腾半天，而模板里已经配好、也验证过了，二十四行的点灯代码只是搭在骨架上的一小块。README 里写死的约定，咱们照着走一遍：

```bash
cp -r project/0_template project/01_blink
rm -rf project/01_blink/build   # 旧产物别带走
```

咱们把 `build/` 删干净是有原因的，`CMakeCache.txt` 里记着上一次配置的绝对路径。带着旧缓存搬到新目录的话，CMake 会拿着旧的路径找文件，在它眼里咱们的新工程还住在老地方，当然找不着。所以复制完的及时动作就是把这个目录删掉，让咱们的新工程从零开始配置。前一台电脑上自动生成的 `build/` 和 `.cache/`，复制的时候本来就不该带走，咱们在[清点家底的那一页](./01-files-and-roles)交代过它们是自动生出来的。

复制完动笔的地方不多，咱们按 README 写的顺序过一遍。这个顺序不用咱们背下来，模板自带的 `README.md` 写着它，[清点家底的那一页](./01-files-and-roles)数过它是五十三行，咱们哪天忘了翻回去照着走就行。头一处改的是目录名，用两位编号加主题的样式，咱们拿 `01_blink` 当例子。然后 `CMakeLists.txt` 里的 `project(STM32F1 ...)` 要改成新名字，改完之后咱们会发现产物名也换成了新名字，别忘了同步。改了它就得同步改 `.vscode/launch.json` 里的 `executable`，不然您按 F5 的时候，VS Code 找的还是旧名字的 elf 文件，而文件其实已经换了名。`main.c` 整个换成新示例的业务逻辑，这是您以后每个工程里真正写代码的地方。用到新外设的时候，咱们去 `firmware/stm32f1xx_hal_conf.h` 把对应模块的开关打开，这些开关是干什么用的，咱们在[公共底座那一页](./04-firmware-and-main)讲过。`firmware/` 三样没有特别的理由就不要动，因为时钟和内存地图一旦改了，前面验证过的行为就未必还成立。

## 配套三件：自检、调试配置、板卡资料

黄金模板带的三件配套，咱们挨个验一遍。

### 头一件：tools/check.sh，环境不对劲就跑它

`tools/check.sh` 把工具链、依赖、从零编译的一串检查一次替您查完。咱们真跑：

```console
$ ./tools/check.sh
== 1/3 工具链 ==
  ok: arm-none-eabi-gcc
  ok: cmake
  ok: make
  ok: openocd
== 2/3 依赖 ==
  ok: third_party/STM32CubeF1
== 3/3 干净编译 ==
...（这里夹着四条 HAL 的 unused parameter 警告，从 stderr 漏进来的，逐字略去）...
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	/tmp/tmp.Ggqcx6XOTF/STM32F1.elf
[PASS] 模板从零编出固件,自检通过
```

有个细节咱们多看一眼。第三步的编译输出，脚本把它丢进了 /dev/null，不过 stderr 还是漏得出来的，咱们照样能在屏幕上看到警告。警告是 HAL 源码自己带出来的四条 unused parameter，[编译选项那一页](./02-cmakelists)实测过它们的来历，咱们当时已经认过一遍了。自检的本体在一个临时目录里从零配置、从零编译，编完了连产物一起删掉，只留尺寸表给您看。尺寸表每一列是什么意思，[下一页讲编译链路](./06-build-chain)的时候咱们逐列认。

以后哪天您觉得环境不对劲了，咱们就把 check.sh 跑一遍。三步里断在了哪一步，问题就藏在了哪一步。工具链那步报缺命令的话，咱们去查 PATH 或者安装。依赖那步报子模块不对的话，多半是咱们还没跑 `git submodule update --init`，或者只跑了一半。编译那步失败的话，咱们把 CMake 的报错往回翻，它一般会指名给咱们看缺的是哪个文件。

### 第二件：.vscode/launch.json，F5 靠它找到一切

第二件咱们看 `.vscode/launch.json`，VS Code 的 Cortex-Debug 扩展靠它找到一切：

```json
{
    "name": "STM32 Debug",
    "type": "cortex-debug",
    "request": "launch",
    "servertype": "openocd",
    "executable": "build/STM32F1.elf",
    "configFiles": [
        "interface/stlink.cfg",
        "target/stm32f1x.cfg"
    ],
    "runToEntryPoint": "main"
}
```

咱们贴的这块是节选，您打开真文件会看到还多出 `version`、`cwd`、`svdFile` 三处，咱们多解释一句 `cwd`，它指定了 OpenOCD 的工作目录，`svdFile` 咱们照模板留空就行，您对不上号的时候别怀疑自己复制错了。

咱们把字段逐个认过去。`type` 指定的是 Cortex-Debug 扩展，`servertype` 让它背后拉起的就是 OpenOCD，openocd 是烧录、调试都管的开源工具，咱们到时候在[烧录链路那一页](./07-flash-and-verify)还要靠它当主力。`executable` 指向带符号的 `.elf`，咱们调试要的是符号，烧录用的才是 `.bin`，您别把它俩弄混。`runToEntryPoint` 让程序一启动就停在了 main。

`configFiles` 里两份配置的出处，咱们专门核对过一件容易含糊的事：它们究竟住在哪。咱们查到它们跟着 OpenOCD 的安装走，笔者的电脑上住在 `/usr/share/openocd/scripts/`，咱们真跑加载验证过：

```console
$ openocd -f interface/stlink.cfg -f target/stm32f1x.cfg -c "echo CONFIG_LOADED_OK" -c shutdown
Open On-Chip Debugger 0.12.0-01004-g9ea7f3d64-dirty (2026-08-27-22:55)
Licensed under GNU GPL v2
For bug reports, read
	http://openocd.org/doc/doxygen/bugs.html
Info : auto-selecting first available session transport "hla_swd". To override use 'transport select <transport>'.
Info : The selected transport took over low-level target control. The results might differ compared to plain JTAG/SWD
CONFIG_LOADED_OK
shutdown command invoked
```

更妙的是，咱们翻 CMakeLists 会看到 `make flash` 用的正是同一对配置文件。F5 和 `make flash` 是同一条物理链路上的两个入口，咱们画成图：

```mermaid
flowchart LR
    A["VS Code 按 F5<br/>Cortex-Debug"] --> C[OpenOCD]
    B["make flash<br/>CMake 自定义动作"] --> C
    C --> D[ST-Link 调试器]
    D -- "SWD 两根信号线" --> E["STM32F103<br/>芯片里的 Flash 与内核"]
```

两个入口各自加载的都是 `interface/stlink.cfg`（认调试器）和 `target/stm32f1x.cfg`（认芯片），走的都是 ST-Link 的线。咱们补一句 SWD，它是调试器和芯片之间走的串行调试协议（Serial Wire Debug），咱们只要接两根信号线，到时候咱们到[烧录链路那一页](./07-flash-and-verify)细看接线。您把一头配明白了，另一头是白送的。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们把 ST-Link 接上 SWD 四根线，您在电脑上按 F5 就行）。
要观察什么：咱们按 F5 启动调试会话，看程序停在咱们代码的哪一行。
预期现象：咱们应当看到程序停在 main 的入口，理由是 `launch.json` 里 `runToEntryPoint` 设的是 main。
手册依据：Cortex-Debug 扩展的配置说明与 OpenOCD 的 launch 配置格式，加[烧录链路那一页](./07-flash-and-verify)贴的 SWD 链路。
记录：待填的模板，笔者还没把 ST-Link 接到开发板上按下 F5 验过这一停。
:::

### 第三件：板卡资料，单独立了一个目录

咱们看的第三件家住在仓库另一处的 `boards/STM32F103C8T6_BluePill` 目录，咱们在模板目录里翻不到它。眼下咱们打开它，看到的样子是一张户口卡，`board_defconfig` 里写的就是两行数：

```text
[basic]
RAM=20KB
FLASH=64KB
```

咱们读户口卡，看到上面给 RAM 登记的是二十 KB，给 Flash 登记的是六十四 KB，咱们拿户口卡跟链接脚本一对，全都对上了，[链接脚本那一页](./03-linker-script)给的两块内存的起点和长度跟它一字不差。引脚速查、接线、电源、采购这些实用的资料，环境篇的硬件附录替咱们收着，咱们在 WSL 和 Windows 两条线的附录里各能找到一份，这里就不重讲了。

板卡资料单独立目录的用意值得您记下：哪天咱们换一块板子，换的只是板卡资料，工程骨架在咱们手里纹丝不动。链接脚本里的容量、调试配置里的目标芯片名，这些地方才是骨架跟板子交界的地方，板卡目录替咱们把交界处登记在案，换板的时候咱们照着核对就行。

咱们顺带交代 `chmod_usb.sh`。WSL 路线每次用调试器之前得放开 ST-Link 的 USB 权限，它干的就是这个活。它的用法和 usbipd（把 Windows 侧的 USB 设备透传给 WSL 的工具）那套操作，环境篇编译烧录的几篇都替咱们讲全了，咱们不重讲。

模板的代码、复制约定和三件配套，咱们到这里都验完了。下一页咱们看 `cmake` 生成的那一堆和 `make` 跑的那一遍，[编译链路](./06-build-chain)把从源文件到固件的路程整个走给您看。
